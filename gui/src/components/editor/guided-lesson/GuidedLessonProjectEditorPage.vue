<script setup lang="ts">
import { computed } from 'vue'
import { useMessageHandle } from '@/utils/exception'
import { useI18n, type LocaleMessage } from '@/utils/i18n'
import { composeQuery, QueryMode, useQueryV2 } from '@/utils/query'
import { useRouteQueryParamStr } from '@/utils/route'
import { usePageTitle } from '@/utils/utils'
import { stringifyProjectFullName } from '@/apis/project'
import type { Metadata, ProjectSerialized } from '@/models/project'
import { GuidedLessonProject } from '@/models/guided-lesson/project'
import { useCourse } from '@/stores/course'
import { openLocalTrial, isValidEntrypoint } from '@/components/tutorials/guided/local-trial'
import { UIButton, UICard, UITextInput } from '@/components/ui'
import { useTutorial } from '@/components/tutorials/tutorial'
import LessonEditorPageLayout from '../common/lesson/LessonEditorPageLayout.vue'
import LessonProjectEditorNavbar from '../common/lesson/LessonProjectEditorNavbar.vue'
import EditorHistoryButtons from '../common/navbar/EditorHistoryButtons.vue'
import { useInvalidateCourseLessons } from '../common/lesson/lesson-editing'
import { useEditorProject } from '../common/use-editor-project'

defineOptions({ inheritAttrs: false })
const props = defineProps<{
  projectData: ProjectSerialized<Metadata> | null
  inEditorPath: string | string[]
}>()
const { directory, projectQuery } = useEditorProject(props, GuidedLessonProject)
const courseID = useRouteQueryParamStr('course', '')
const courseQuery = useCourse(() => (directory ? null : courseID.value || null), { mode: QueryMode.Snapshot })
const stateQueryRet = useQueryV2({
  queryFn: async (ctx) => {
    const [projectState, course] = await Promise.all([composeQuery(ctx, projectQuery), composeQuery(ctx, courseQuery)])
    return { ...projectState, course }
  }
})
const state = stateQueryRet.data
const course = computed(() => state.value?.course)
defineExpose({ initQuery: stateQueryRet })

const { t } = useI18n()
const tutorial = useTutorial()
const lesson = computed(() => {
  const { owner, name } = state.value?.project.metadata ?? {}
  if (course.value?.kind !== 'guided' || owner == null || name == null) return null
  if (!course.value.lessons.includes(stringifyProjectFullName(owner, name))) return null
  return { owner, name, courseID: course.value.id }
})
const { fn: learn, isLoading: isStartingLesson } = useMessageHandle(
  async () => {
    if (directory) {
      if (
        !window.confirm(
          t({
            en: 'Send this lesson’s prompt to Copilot online and start a trial in a new tab?',
            zh: '将本课提示词发送给在线 Copilot 并在新标签页试学？'
          })
        )
      )
        return
      return openLocalTrial(async () => {
        await directory.sync()
        const current = project.value
        if (!current) throw new Error('Missing lesson')
        return {
          entrypoint: current.entrypoint,
          prompt: current.prompt,
          title: current.metadata.displayName ?? directory.name
        }
      })
    }
    if (lesson.value != null) await tutorial.startLesson(lesson.value)
  },
  { en: 'Failed to preview lesson', zh: '无法预览这节课' }
)

const project = computed(() => projectQuery.data.value?.project ?? null)
useInvalidateCourseLessons(project)
usePageTitle(() => {
  const title = project.value?.metadata.displayName ?? props.projectData?.metadata.displayName ?? directory?.name ?? ''
  return [
    { en: title, zh: title },
    { en: 'Lesson editor', zh: '编辑这节课' }
  ]
})
function validateGuidedLessonEntrypoint(value: string): LocaleMessage | null {
  if (value === '') return { en: 'Enter a starting path', zh: '请输入起始地址' }
  if (isValidEntrypoint(value)) return null
  return { en: 'Enter an XBuilder path starting with /', zh: '请输入以 / 开头的 XBuilder 站内路径' }
}

const editPrompt = { name: { en: 'Edit prompt', zh: '编辑提示词' }, mergeable: true }
const editEntrypoint = { name: { en: 'Edit entrypoint', zh: '编辑起始地址' }, mergeable: true }
function edit(field: 'entrypoint' | 'prompt', value: string) {
  const current = state.value
  if (!current) return
  const update = () => (field === 'prompt' ? current.project.setPrompt(value) : current.project.setEntrypoint(value))
  return current.history.doAction(field === 'prompt' ? editPrompt : editEntrypoint, update)
}

const entrypointError = computed(() =>
  project.value == null ? null : validateGuidedLessonEntrypoint(project.value.entrypoint)
)
</script>

<template>
  <LessonEditorPageLayout v-if="state != null" :state="state">
    <LessonProjectEditorNavbar>
      <template #history><EditorHistoryButtons /></template>
      <template #actions>
        <UIButton
          v-if="directory || lesson != null"
          v-radar="{ name: 'preview-button', desc: 'Start the Guided lesson in the learner view' }"
          class="mr-3"
          size="small"
          type="secondary"
          :loading="isStartingLesson"
          @click="learn"
        >
          {{ $t({ en: 'Preview', zh: '预览' }) }}
        </UIButton>
      </template>
    </LessonProjectEditorNavbar>
    <main class="flex min-w-0 flex-[1_1_0] flex-col items-center p-4 pt-2">
      <UICard class="box-border flex w-full max-w-3xl flex-col gap-4 p-5">
        <label class="flex flex-col gap-1 text-sm">
          <span>{{ $t({ en: 'Entrypoint', zh: '起始地址' }) }}</span>
          <UITextInput
            v-radar="{ name: 'entrypoint-input', desc: 'XBuilder path the learner starts at' }"
            :value="state.project.entrypoint"
            :placeholder="$t({ en: 'e.g., /editor/owner/project', zh: '例如 /editor/owner/project' })"
            @update:value="edit('entrypoint', $event)"
          />
          <span v-if="entrypointError != null" class="text-red-main" role="status">{{ $t(entrypointError) }}</span>
        </label>
        <label class="flex flex-col gap-1 text-sm">
          <span>{{ $t({ en: 'Prompt for Copilot', zh: 'Copilot 提示词' }) }}</span>
          <UITextInput
            v-radar="{ name: 'prompt-input', desc: 'Instructions Copilot follows when guiding the learner' }"
            type="textarea"
            :rows="12"
            :value="state.project.prompt"
            @update:value="edit('prompt', $event)"
          />
        </label>
      </UICard>
    </main>
  </LessonEditorPageLayout>
</template>
