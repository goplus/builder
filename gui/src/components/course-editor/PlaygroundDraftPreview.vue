<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue'
import { getCourseManagementRoute } from '@/apps/xbuilder/router'
import type { CourseSeriesDetail } from '@/apis/course-series'
import { cloudHelpers } from '@/models/common/cloud'
import { useMessageHandle } from '@/utils/exception'
import { QueryMode, useQuery } from '@/utils/query'
import { path2PathSegments, type IScopedRouter } from '@/utils/route'
import { PlaygroundCourseProject } from '@/models/playground-course/project'
import { useCopilot } from '@/components/copilot/context'
import CoursePlayground from '@/components/tutorials/playground/CoursePlayground.vue'
import CoursePlaygroundCompletionModal from '@/components/tutorials/playground/CoursePlaygroundCompletionModal.vue'
import type { PlaygroundCourseCompletion } from '@/components/tutorials/playground/program'
import { UIButton, useModal } from '@/components/ui'

const props = defineProps<{
  project: PlaygroundCourseProject
  router: IScopedRouter
  series?: CourseSeriesDetail | null
}>()
const emit = defineEmits<{ exit: [] }>()
const copilot = useCopilot()
const authorSession = copilot.exportCurrentSession()
const authorPanelOpen = copilot.active
const completionModal = useModal(CoursePlaygroundCompletionModal)

const selectedID = ref(props.project.metadata.id)
const position = computed(() => props.series?.courses.findIndex((course) => course.id === selectedID.value) ?? -1)
const previous = computed(() => (position.value > 0 ? props.series?.courses[position.value - 1] : null))
const next = computed(() => (position.value >= 0 ? props.series?.courses[position.value + 1] : null))
let loadedID = selectedID.value

const preview = useQuery({
  queryKey: () => [selectedID.value],
  mode: QueryMode.BlockingRefresh,
  queryFn: async ({ signal, source }) => {
    const id = selectedID.value
    const selected = props.series?.courses[position.value]
    const serialized =
      selected == null || id === props.project.metadata.id
        ? await props.project.export(signal)
        : await cloudHelpers.load(selected.owner, selected.name, false, signal)
    const snapshot = new PlaygroundCourseProject()
    try {
      await snapshot.load(serialized, signal)
      signal.throwIfAborted()
      if (id !== loadedID || source === 'refetch' || props.router.currentPath.value.length === 0) {
        await props.router.push(path2PathSegments(snapshot.config?.inEditorPath ?? ''), { replace: true })
      }
      signal.throwIfAborted()
      loadedID = id
      snapshot.disposeOnSignal(signal)
      return snapshot
    } catch (error) {
      snapshot.dispose()
      throw error
    }
  },
  failureSummaryMessage: { en: 'Failed to load course preview', zh: '加载课程预览失败' }
})

const { fn: onCompleted } = useMessageHandle(
  async (completion: PlaygroundCourseCompletion) => {
    const course = preview.data.value
    if (course == null) return
    const { id, displayName, name } = course.metadata
    if (id == null) return
    const action = await completionModal(
      {
        course: { id, title: displayName || name || '' },
        series: props.series,
        preview: true,
        feedback: completion.feedback
      },
      { signal: course.getSignal() }
    )
    if (course.isDisposed) return
    if (action === 'retry') preview.refetch()
    if (action === 'next' && next.value != null) selectedID.value = next.value.id
    if (action === 'exit') emit('exit')
  },
  { en: 'Failed to finish the preview', zh: '结束预览失败' }
)

onUnmounted(() => {
  if (authorSession != null) copilot.restoreSession(authorSession)
  else copilot.endCurrentSession()
  if (authorPanelOpen) copilot.open()
  else copilot.close()
})
</script>

<template>
  <section class="flex min-h-full w-full flex-col">
    <header class="flex items-center gap-3 bg-primary-100 px-4 py-1 text-sm">
      <span class="flex-1 truncate"
        >{{ $t({ en: 'Course preview', zh: '课程预览' }) }} ·
        {{ preview.data.value?.metadata.displayName || preview.data.value?.name }}</span
      >
      <template v-if="series != null">
        <RouterLink :to="getCourseManagementRoute(series.id)">{{ series.title }}</RouterLink>
        <UIButton v-if="previous != null" type="secondary" size="small" @click="selectedID = previous.id">{{
          $t({ en: 'Previous course', zh: '上一课' })
        }}</UIButton>
        <UIButton v-if="next != null" type="secondary" size="small" @click="selectedID = next.id">{{
          $t({ en: 'Next course', zh: '下一课' })
        }}</UIButton>
      </template>
      <UIButton
        v-radar="{ name: 'back-to-editor-button', desc: 'Stop previewing and return to the course editor' }"
        type="secondary"
        size="small"
        @click="emit('exit')"
      >
        {{ $t({ en: 'Back to editor', zh: '返回编辑器' }) }}
      </UIButton>
    </header>
    <CoursePlayground
      class="flex-1"
      :project-query-ret="preview"
      :router="router"
      @course-completed="onCompleted"
      @course-restart="preview.refetch"
    />
  </section>
</template>
