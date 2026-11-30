<script setup lang="ts">
import { onUnmounted } from 'vue'
import { useMessageHandle } from '@/utils/exception'
import { QueryMode, useQuery } from '@/utils/query'
import { path2PathSegments, type IScopedRouter } from '@/utils/route'
import type { PlaygroundCourseProject } from '@/models/playground-course/project'
import { TutorialProject } from '@/models/tutorial/project'
import { useCopilot } from '@/components/copilot/context'
import CoursePlayground from '@/components/tutorials/playground/CoursePlayground.vue'
import CoursePlaygroundCompletionModal from '@/components/tutorials/playground/CoursePlaygroundCompletionModal.vue'
import type { PlaygroundCourseCompletion } from '@/components/tutorials/playground/program'
import { UIButton, useModal } from '@/components/ui'

const props = defineProps<{
  project: PlaygroundCourseProject
  router: IScopedRouter
}>()
const emit = defineEmits<{ exit: [] }>()
const copilot = useCopilot()
const authorSession = copilot.exportCurrentSession()
const authorPanelOpen = copilot.active
const completionModal = useModal(CoursePlaygroundCompletionModal)

const preview = useQuery({
  queryKey: () => [props.project.metadata.id],
  mode: QueryMode.BlockingRefresh,
  queryFn: async ({ signal, source }) => {
    const { metadata, files } = await props.project.export(signal)
    const snapshot = new TutorialProject()
    try {
      snapshot.setMetadata({ title: metadata.displayName, id: metadata.id })
      await snapshot.loadFiles(files)
      signal.throwIfAborted()
      if (source === 'refetch' || props.router.currentPath.value.length === 0) {
        await props.router.push(path2PathSegments(snapshot.config?.inEditorPath ?? ''), { replace: true })
      }
      signal.throwIfAborted()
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
    const action = await completionModal(
      { course, series: null, feedback: completion.feedback },
      { signal: course.getSignal() }
    )
    if (course.isDisposed) return
    if (action === 'retry') preview.refetch()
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
      <span class="flex-1 truncate">{{ $t({ en: 'Course preview', zh: '课程预览' }) }}</span>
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
