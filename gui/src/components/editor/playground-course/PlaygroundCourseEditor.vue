<script setup lang="ts">
import { computed, useTemplateRef, watch } from 'vue'
import { useMessageHandle } from '@/utils/exception'
import type { IScopedRouter } from '@/utils/route'
import { PlaygroundCourseProject } from '@/models/playground-course/project'
import EditorHistoryButtons from '@/components/editor/common/navbar/EditorHistoryButtons.vue'
import EditorModeSwitch from '@/components/editor/common/navbar/EditorModeSwitch.vue'
import { UIButton, UIDetailedLoading, UIError } from '@/components/ui'
import CourseEditor from './CourseEditor.vue'
import CourseProjectEditor from '../common/course/CourseProjectEditor.vue'
import { useCourseEditorLoading, type CourseEditorProps } from '../common/course/course-editor-loading'

defineOptions({ inheritAttrs: false })
const props = defineProps<CourseEditorProps>()

function isPreview(router: IScopedRouter) {
  return router.currentPath.value[0] === 'preview'
}

const { projectQuery, seriesQuery, router } = useCourseEditorLoading(
  props,
  () => new PlaygroundCourseProject(),
  isPreview
)
const project = computed(() => projectQuery.data.value?.project ?? null)
const inPreview = computed(() => isPreview(router))
const playgroundEditor = useTemplateRef<InstanceType<typeof CourseEditor>>('playgroundEditor')
let returnPath: string[] = []
watch(
  () => project.value?.metadata.id,
  () => {
    returnPath = []
  }
)

const preview = useMessageHandle(
  async () => {
    returnPath = router.currentPath.value
    await router.push(['preview'])
  },
  { en: 'Failed to open course preview', zh: '打开课程预览失败' }
)
</script>

<template>
  <CourseProjectEditor
    v-if="project != null && !seriesQuery.isLoading.value && seriesQuery.error.value == null"
    :key="project.metadata.id"
    :project="project"
    :editing="projectQuery.data.value!.editing"
    :series="seriesQuery.data.value"
    :router="router"
    :in-preview="inPreview"
  >
    <template #history>
      <EditorHistoryButtons
        v-if="playgroundEditor != null && !playgroundEditor.activeEditorState?.codeReadOnly"
        :history="playgroundEditor.history"
      />
    </template>
    <template #preview>
      <EditorModeSwitch
        v-if="playgroundEditor?.activeEditorState != null"
        :state="playgroundEditor.activeEditorState"
      />
      <UIButton
        v-radar="{ name: 'preview-button', desc: 'Preview the current draft as a learner' }"
        size="small"
        type="secondary"
        :loading="preview.isLoading.value"
        @click="preview.fn"
        >{{ $t({ en: 'Preview', zh: '预览' }) }}</UIButton
      >
    </template>
    <template #default="{ importCount }">
      <CourseEditor
        :key="importCount"
        ref="playgroundEditor"
        :project="project"
        :router="router"
        :series="seriesQuery.data.value"
        @exit-preview="router.push(returnPath)"
      />
    </template>
  </CourseProjectEditor>
  <section v-else class="flex min-h-full items-center justify-center">
    <UIDetailedLoading
      v-if="projectQuery.isLoading.value || seriesQuery.isLoading.value"
      :percentage="projectQuery.progress.value.percentage"
    >
      {{ $t({ en: 'Loading course...', zh: '加载课程中...' }) }}
    </UIDetailedLoading>
    <UIError v-else-if="seriesQuery.error.value != null" :retry="seriesQuery.refetch">{{
      $t(seriesQuery.error.value.userMessage)
    }}</UIError>
    <UIError v-else-if="projectQuery.error.value != null" :retry="projectQuery.refetch">{{
      $t(projectQuery.error.value.userMessage)
    }}</UIError>
  </section>
</template>
