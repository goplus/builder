<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue'
import { getCleanupSignal } from '@/utils/disposable'
import { useMessageHandle } from '@/utils/exception'
import { useI18n } from '@/utils/i18n'
import { useQueryV2 } from '@/utils/query'
import { usePageTitle } from '@/utils/utils'
import { ProjectType, type ProjectData } from '@/apis/project'
import { useSignedIn } from '@/stores/user'
import { UIButton, UICard, UICheckbox, UIIcon, UIError, UILoading, useConfirmDialog, useMessage } from '@/components/ui'
import { deleteUnassignedLessons, listLessons } from '@/components/course/management/lessons'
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
const onlyUnassigned = ref(false)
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
    <UICard class="px-5 py-3">
      <UILoading v-if="isLoading" class="py-12" />
      <UIError v-else-if="error != null" :retry="refetch">{{ $t(error.userMessage) }}</UIError>
      <template v-else-if="data != null">
        <div class="my-3 flex min-h-8 flex-wrap items-center justify-between gap-3">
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
        <ul v-else>
          <li
            v-for="{ project, course } in shown"
            :key="project.id"
            class="flex items-center gap-4 border-t border-grey-400 py-4"
          >
            <div class="min-w-0 flex-1">
              <RouterLink
                v-radar="{ name: 'lesson-link', attrs: { name: project.name }, desc: 'View lesson details' }"
                class="block truncate text-title hover:text-primary-main"
                :to="getProjectPageRoute(project.owner, project.name)"
              >
                {{ project.displayName || project.name }}
              </RouterLink>
              <p class="mt-1 truncate text-sm text-grey-800" :title="project.name">
                {{
                  $t(project.type === ProjectType.GuidedLesson ? courseKindNames.guided : courseKindNames.playground)
                }}
                · {{ project.name }}
              </p>
            </div>
            <span v-if="course != null" class="max-w-1/2 truncate text-grey-800" :title="course.title">{{
              $t({ en: `Course: ${course.title}`, zh: `所属课程：${course.title}` })
            }}</span>
            <template v-else>
              <span v-if="!onlyUnassigned" class="text-grey-800">{{
                $t({ en: 'Not in a course', zh: '未关联课程' })
              }}</span>
              <UIButton
                v-radar="{ name: 'delete-lesson', attrs: { name: project.name }, desc: 'Delete this lesson' }"
                type="neutral"
                size="small"
                :disabled="deleting"
                @click="remove(project)"
              >
                {{ $t({ en: 'Delete', zh: '删除' }) }}
              </UIButton>
            </template>
          </li>
        </ul>
      </template>
    </UICard>
  </div>
</template>
