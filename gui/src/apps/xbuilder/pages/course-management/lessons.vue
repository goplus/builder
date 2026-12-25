<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue'
import { getCleanupSignal } from '@/utils/disposable'
import { useMessageHandle } from '@/utils/exception'
import { useI18n } from '@/utils/i18n'
import { useQueryV2 } from '@/utils/query'
import { usePageTitle } from '@/utils/utils'
import { ProjectType, type ProjectData } from '@/apis/project'
import { useSignedIn } from '@/stores/user'
import { UIButton, UICheckbox, UIIcon, UIError, UILoading, useConfirmDialog, useMessage } from '@/components/ui'
import { deleteUnassignedLessons, listLessons } from '@/components/course/management/lessons'
import LessonItem from '@/components/course/management/LessonItem.vue'
import { courseKindNames } from '@/components/course/management/kind'
import { getCourseManagementRoute, getProjectPageRoute } from '../../router'

const title = { en: 'My lessons', zh: '我的课' }
usePageTitle(title)
const { t } = useI18n()
const signedIn = useSignedIn()
const owner = computed(() => signedIn.user?.username ?? null)
const { data, error, isLoading, refetch } = useQueryV2({
  queryFn: async ({ signal }) => (owner.value == null ? [] : listLessons(owner.value, signal)),
  failureSummaryMessage: { en: 'Failed to load lessons and courses', zh: '加载列表失败' }
})
const onlyUnassigned = ref(true)
const unassigned = computed(() => data.value?.filter((row) => row.course == null) ?? [])
const shown = computed(() => (onlyUnassigned.value ? unassigned.value : data.value))

const confirm = useConfirmDialog()
const message = useMessage()
const pageSignal = getCleanupSignal(onUnmounted)
const { fn: remove, isLoading: deleting } = useMessageHandle(
  async (lesson?: ProjectData) => {
    const targets = lesson == null ? unassigned.value.map((row) => row.project) : [lesson]
    const count = targets.length
    if (count === 0) return
    const { displayName, name } = targets[0]
    const label = displayName && displayName !== name ? `${displayName} (${name})` : name
    await confirm({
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
    try {
      const deleted = await message.withLoading(
        deleteUnassignedLessons(targets, () => owner.value, pageSignal),
        t({ en: 'Deleting lessons', zh: '正在删除' })
      )
      if (pageSignal.aborted || owner.value !== targets[0].owner) return
      if (deleted === count)
        message.success(t({ en: `Deleted ${count} lesson${count === 1 ? '' : 's'}.`, zh: `已删除 ${count} 节课。` }))
      else
        message.warning(
          t({
            en: `Deleted ${deleted} of ${count}. Check the refreshed list before trying again.`,
            zh: `共 ${count} 节课，已删除 ${deleted} 节。请核对刷新后的列表再试。`
          })
        )
    } finally {
      if (!pageSignal.aborted) refetch()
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
          v-radar="{ name: 'unassigned-lessons-filter', desc: 'Show only lessons outside courses' }"
          :disabled="deleting"
        >
          {{
            $t({
              en: `Not in a course (${unassigned.length} of ${data.length})`,
              zh: `只看未关联课程的课（${unassigned.length} / ${data.length}）`
            })
          }}
        </UICheckbox>
        <UIButton
          v-if="onlyUnassigned && unassigned.length > 0"
          v-radar="{ name: 'delete-unassigned-lessons', desc: 'Delete all lessons outside courses' }"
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
              v-radar="{ name: 'lesson-link', attrs: { name: project.name }, desc: 'View lesson details' }"
              class="flex flex-none flex-col gap-1 bg-grey-100 px-4 pb-3 text-sm text-grey-800 no-underline after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-primary-main"
              :to="getProjectPageRoute(project.owner, project.name)"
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
              <span v-else class="text-yellow-700">{{ $t({ en: 'Not in a course', zh: '未关联课程' }) }}</span>
            </RouterLink>
          </template>
          <UIButton
            v-if="course == null"
            v-radar="{ name: 'delete-lesson', attrs: { name: project.name }, desc: 'Delete this lesson' }"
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
