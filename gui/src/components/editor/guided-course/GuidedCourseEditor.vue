<script setup lang="ts">
import { computed } from 'vue'
import { GuidedCourseProject } from '@/models/guided-course/project'
import { UICard, UIDetailedLoading, UIError, UITextInput } from '@/components/ui'
import CourseProjectEditor from '../common/course/CourseProjectEditor.vue'
import { useCourseEditorLoading, type CourseEditorProps } from '../common/course/course-editor-loading'

defineOptions({ inheritAttrs: false })
const props = defineProps<CourseEditorProps>()
const { projectQuery, seriesQuery, router } = useCourseEditorLoading(props, () => new GuidedCourseProject())
const project = computed(() => projectQuery.data.value?.project ?? null)
</script>

<template>
  <CourseProjectEditor
    v-if="project != null && !seriesQuery.isLoading.value && seriesQuery.error.value == null"
    :key="project.metadata.id"
    v-slot="{ importCount }"
    :project="project"
    :editing="projectQuery.data.value!.editing"
    :series="seriesQuery.data.value"
    :router="router"
  >
    <main :key="importCount" class="flex flex-1 flex-col items-center overflow-y-auto p-4">
      <UICard class="box-border flex w-full max-w-3xl flex-col gap-4 p-5">
        <label class="flex flex-col gap-1 text-sm">
          <span>{{ $t({ en: 'Entrypoint', zh: '起始地址' }) }}</span>
          <UITextInput
            v-radar="{ name: 'entrypoint-input', desc: 'XBuilder path the learner starts at' }"
            :value="project.entrypoint"
            :placeholder="$t({ en: 'e.g., /editor/owner/project', zh: '例如 /editor/owner/project' })"
            @update:value="project.setEntrypoint($event)"
          />
        </label>
        <label class="flex flex-col gap-1 text-sm">
          <span>{{ $t({ en: 'Prompt for Copilot', zh: 'Copilot 提示词' }) }}</span>
          <UITextInput
            v-radar="{ name: 'prompt-input', desc: 'Instructions Copilot follows when guiding the learner' }"
            type="textarea"
            :rows="12"
            :value="project.prompt"
            @update:value="project.setPrompt($event)"
          />
        </label>
      </UICard>
    </main>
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
