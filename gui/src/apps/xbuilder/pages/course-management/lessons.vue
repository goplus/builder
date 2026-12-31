<script lang="ts">
import type { ByPage, PaginationParams } from '@/apis/common'
import { listSignedInUserCourses, type Course } from '@/apis/course'
import { listSignedInUserProjects, parseProjectFullName, ProjectType } from '@/apis/project'

const title = { en: 'My lessons', zh: '我的课' }

async function listAll<T extends { id: string }>(list: (params: PaginationParams) => Promise<ByPage<T>>) {
  const items: T[] = []
  let total: number | null = null
  for (let pageIndex = 1; ; pageIndex++) {
    const page = await list({ pageIndex, pageSize: 100 })
    total ??= page.total
    if (page.total !== total) throw new Error('List changed during pagination')
    items.push(...page.data)
    if (page.data.length === 0 || items.length >= total) break
  }
  if (items.length !== total || new Set(items.map((item) => item.id)).size !== total) {
    throw new Error('Inconsistent lesson or course list')
  }
  return items
}

async function coursesByLesson(owner: string, signal: AbortSignal) {
  const courses = await listAll((params) =>
    listSignedInUserCourses({ ...params, orderBy: 'createdAt', sortOrder: 'asc' }, signal)
  )
  const byName = new Map<string, Course>()
  for (const course of courses) {
    if (course.owner !== owner) throw new Error('Unexpected course owner')
    for (const fullName of course.lessons) {
      const lesson = parseProjectFullName(fullName)
      if (lesson.owner !== owner) throw new Error('Unexpected lesson owner')
      byName.set(lesson.project, course)
    }
  }
  return byName
}

async function listLessons(owner: string, signal: AbortSignal) {
  const projects = (type: ProjectType) =>
    listAll((params) => listSignedInUserProjects({ ...params, type, orderBy: 'updatedAt', sortOrder: 'desc' }, signal))
  const [guided, playground, courses] = await Promise.all([
    projects(ProjectType.GuidedLesson),
    projects(ProjectType.PlaygroundLesson),
    coursesByLesson(owner, signal)
  ])
  return [...guided, ...playground]
    .filter(
      (project) =>
        project.owner === owner &&
        (project.type === ProjectType.GuidedLesson || project.type === ProjectType.PlaygroundLesson)
    )
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
    .map((project) => ({ project, course: courses.get(project.name) ?? null }))
}
</script>

<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue'
import { forEachConcurrently } from '@/utils/concurrency-limit'
import { getCleanupSignal } from '@/utils/disposable'
import { Cancelled, capture, useMessageHandle } from '@/utils/exception'
import { useI18n } from '@/utils/i18n'
import { useQueryV2 } from '@/utils/query'
import { usePageTitle } from '@/utils/utils'
import { deleteProject, type ProjectData } from '@/apis/project'
import { useSignedIn } from '@/stores/user'
import { UIButton, UICheckbox, UIIcon, UIError, UILoading, useConfirmDialog, useMessage } from '@/components/ui'
import LessonItem from '@/components/course/management/LessonItem.vue'
import { usePageModals } from '@/components/course/management/page-modals'
import { courseKindNames } from '@/components/course/management/kind'
import { getCourseManagementRoute, getLessonEditorRoute } from '../../router'

usePageTitle(title)
const { t } = useI18n()
const signedIn = useSignedIn()
const currentOwner = computed(() => signedIn.user?.username ?? null)

const { data, error, isLoading, refetch } = useQueryV2({
  queryFn: async ({ signal }) => (currentOwner.value == null ? [] : listLessons(currentOwner.value, signal)),
  failureSummaryMessage: { en: 'Failed to load lessons and courses', zh: '加载列表失败' }
})
const onlyUnassigned = ref(true)
const unassigned = computed(() => data.value?.filter((row) => row.course == null) ?? [])
const shown = computed(() => (onlyUnassigned.value ? unassigned.value : data.value))

const confirm = useConfirmDialog()
const { keepPageFor } = usePageModals()
const message = useMessage()
const pageSignal = getCleanupSignal(onUnmounted)

function deleteLessonLabel(name: string) {
  return t({ en: `Delete lesson "${name}"`, zh: `删除“${name}”` })
}

function isActiveOwner(owner: string) {
  return !pageSignal.aborted && currentOwner.value === owner
}

async function deleteUnassignedLessons(owner: string, lessons: ProjectData[]) {
  const latest = await listLessons(owner, pageSignal)
  const byId = new Map(latest.map((row) => [row.project.id, row]))
  let deleted = 0
  let failed = 0
  await forEachConcurrently(lessons, 8, async (lesson) => {
    if (!isActiveOwner(owner)) throw new Cancelled()
    // DELETE uses the project name. Only delete the unchanged project the user confirmed.
    const row = byId.get(lesson.id)
    if (
      row == null ||
      row.course != null ||
      row.project.name !== lesson.name ||
      row.project.type !== lesson.type ||
      row.project.revision !== lesson.revision
    ) {
      return
    }
    try {
      await deleteProject(owner, lesson.name)
      deleted++
    } catch (error) {
      failed++
      capture(error, 'Failed to delete an unassigned lesson')
    }
  })
  return { deleted, failed }
}

const { fn: remove, isLoading: deleting } = useMessageHandle(
  async (lesson?: ProjectData) => {
    const targets = lesson == null ? unassigned.value.map((row) => row.project) : [lesson]
    const count = targets.length
    if (count === 0) return
    const { owner, displayName, name } = targets[0]
    const label = displayName && displayName !== name ? `${displayName} (${name})` : name
    await keepPageFor(
      confirm({
        type: 'warning',
        title: t(
          count === 1
            ? { en: 'Delete lesson?', zh: '删除这节课？' }
            : { en: 'Delete all unassigned lessons?', zh: '删除所有未关联课程的课？' }
        ),
        content: t(
          count === 1
            ? {
                en: `"${label}" will be deleted. This cannot be undone.`,
                zh: `将删除“${label}”。此操作不可撤销。`
              }
            : {
                en: `All ${count} unassigned lessons will be deleted. This cannot be undone.`,
                zh: `将删除全部 ${count} 节未关联课程的课。此操作不可撤销。`
              }
        ),
        confirmText: t({ en: 'Delete', zh: '删除' })
      })
    )
    if (!isActiveOwner(owner)) return
    try {
      const { deleted, failed } = await message.withLoading(
        deleteUnassignedLessons(owner, targets),
        t({ en: 'Deleting lessons', zh: '正在删除' })
      )
      if (!isActiveOwner(owner)) return
      if (deleted === count) {
        message.success(t({ en: `Deleted ${count} lesson${count === 1 ? '' : 's'}.`, zh: `已删除 ${count} 节课。` }))
      } else if (failed === count) {
        message.error(
          t({ en: `Failed to delete ${failed} lesson${failed === 1 ? '' : 's'}.`, zh: `${failed} 节课删除失败。` })
        )
      } else {
        const skipped = count - deleted - failed
        message.warning(
          t({
            en: `Deleted ${deleted} of ${count}. ${skipped} skipped, ${failed} failed.`,
            zh: `共 ${count} 节课，已删除 ${deleted} 节，跳过 ${skipped} 节，删除失败 ${failed} 节。`
          })
        )
      }
    } catch (error) {
      if (!isActiveOwner(owner)) throw new Cancelled()
      throw error
    } finally {
      if (isActiveOwner(owner)) refetch()
    }
  },
  { en: 'Failed to delete lessons', zh: '删除失败' }
)
</script>

<template>
  <div class="flex flex-col gap-6">
    <header class="flex min-h-10 items-center gap-3">
      <RouterLink
        v-radar="{ name: 'course-management-link', desc: 'Return to the list of courses' }"
        class="flex items-center gap-2 text-primary-main hover:underline"
        :to="getCourseManagementRoute()"
      >
        <UIIcon type="back" />
        {{ $t({ en: 'Course management', zh: '课程管理' }) }}
      </RouterLink>
      <h1 class="m-0 text-2xl text-title">{{ $t(title) }}</h1>
    </header>
    <UILoading v-if="isLoading" class="py-12" />
    <UIError v-else-if="error != null" :retry="refetch">{{ $t(error.userMessage) }}</UIError>
    <template v-else-if="data != null">
      <div class="flex min-h-8 flex-wrap items-center justify-between gap-3">
        <UICheckbox
          v-model:checked="onlyUnassigned"
          v-radar="{ name: 'unassigned-lessons-filter', desc: 'Show only unassigned lessons' }"
          :disabled="deleting"
        >
          {{
            $t({
              en: `Show only unassigned lessons (${unassigned.length} of ${data.length})`,
              zh: `只看未关联课程的课（${unassigned.length} / ${data.length}）`
            })
          }}
        </UICheckbox>
        <UIButton
          v-if="onlyUnassigned && unassigned.length > 0"
          v-radar="{ name: 'delete-unassigned-lessons', desc: 'Delete all unassigned lessons' }"
          type="red"
          :disabled="deleting"
          @click="remove()"
        >
          {{ $t({ en: `Delete all (${unassigned.length})`, zh: `全部删除（${unassigned.length}）` }) }}
        </UIButton>
      </div>
      <p v-if="!shown?.length" class="py-12 text-center text-grey-800">
        {{
          $t(
            data.length === 0
              ? { en: 'No lessons yet', zh: '还没有创建任何课' }
              : { en: 'All lessons belong to a course.', zh: '所有课都已关联课程。' }
          )
        }}
      </p>
      <ul v-else class="m-0 flex flex-wrap gap-5 p-0">
        <LessonItem v-for="{ project, course } in shown" :key="project.id" :lesson="project">
          <template #footer>
            <RouterLink
              v-radar="{
                name: 'lesson-link',
                attrs: { name: project.name },
                label: project.displayName || project.name,
                desc: 'Open the lesson editor'
              }"
              class="flex flex-none flex-col gap-1 bg-grey-100 px-4 pb-3 text-sm text-grey-800 no-underline after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-primary-main"
              :to="getLessonEditorRoute({ owner: project.owner, name: project.name, courseID: course?.id })"
              :title="[project.displayName, project.name, course?.title].filter(Boolean).join(' · ')"
            >
              <span class="truncate">
                {{
                  $t(project.type === ProjectType.GuidedLesson ? courseKindNames.guided : courseKindNames.playground)
                }}
                · {{ project.name }}
              </span>
              <span v-if="course != null" class="flex items-center gap-1">
                <UIIcon
                  type="tutorial"
                  class="size-4 flex-none"
                  role="img"
                  :aria-label="$t({ en: 'Course', zh: '所属课程' })"
                />
                <span class="truncate">{{ course.title }}</span>
              </span>
              <span v-else class="text-yellow-700">{{ $t({ en: 'Unassigned', zh: '未关联课程' }) }}</span>
            </RouterLink>
          </template>
          <UIButton
            v-if="course == null"
            v-radar="{
              name: 'delete-lesson',
              attrs: { name: project.name },
              label: deleteLessonLabel(project.displayName || project.name),
              desc: 'Delete this lesson'
            }"
            type="white"
            size="small"
            :disabled="deleting"
            @click="remove(project)"
          >
            {{ $t({ en: 'Delete', zh: '删除' }) }}
          </UIButton>
        </LessonItem>
      </ul>
    </template>
  </div>
</template>
