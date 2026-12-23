<script setup lang="ts">
import { useRegisterFeedbackContextProvider } from '@/components/feedback'
import { computed } from 'vue'
import { useMessageHandle } from '@/utils/exception'
import type { LocaleMessage } from '@/utils/i18n'
import { composeQuery, QueryMode, useQueryV2 } from '@/utils/query'
import { useRouteQueryParamStr } from '@/utils/route'
import { usePageTitle } from '@/utils/utils'
import { stringifyProjectFullName } from '@/apis/project'
import { isCloudProject, type EditorProjectData } from '../project-editor'
import { GuidedLessonProject } from '@/models/guided-lesson/project'
import { useCourse } from '@/stores/course'
import EditorContextProvider from '../common/EditorContextProvider.vue'
import EditorPageLayout from '@/components/common/EditorPageLayout.vue'
import { useTutorial } from '@/components/tutorials/tutorial'
import { UIButton, UICard, UITextInput } from '@/components/ui'
import LessonProjectEditorNavbar from '../common/lesson/LessonProjectEditorNavbar.vue'
import { useEditorPageNavigationGuard } from '../common/editor-page-navigation'
import { useCreateEditing, noLocalCache } from '../common/editing'
import { History } from '../common/history'
import { useInvalidateCourseLessons } from '../common/lesson/lesson-editing'

defineOptions({ inheritAttrs: false })
const props = defineProps<{
  projectData: EditorProjectData
  inEditorPath: string | string[]
}>()
const createEditing = useCreateEditing(isCloudProject(props.projectData) ? undefined : noLocalCache)
const projectQuery = useQueryV2({
  queryKey: () => [props.projectData.metadata.id],
  queryFn: async (ctx) => {
    const { signal } = ctx
    signal.throwIfAborted()
    const project = new GuidedLessonProject()
    project.disposeOnSignal(signal)
    const editing = createEditing(project)
    editing.disposeOnSignal(signal)
    if (isCloudProject(props.projectData)) await editing.loadProject(props.projectData, ctx)
    else await project.load(props.projectData, signal)
    editing.startEditing()
    return { project, editing, history: new History(project) }
  },
  failureSummaryMessage: { en: 'Failed to load project', zh: '加载项目失败' }
})
useEditorPageNavigationGuard(() => projectQuery.data.value?.editing ?? null)
const courseID = useRouteQueryParamStr('course', '')
const courseQuery = useCourse(() => (isCloudProject(props.projectData) ? courseID.value || null : null), {
  mode: QueryMode.Snapshot
})
const sessionQuery = useQueryV2({
  queryFn: async (ctx) => {
    const [projectSession, course] = await Promise.all([
      composeQuery(ctx, projectQuery),
      composeQuery(ctx, courseQuery)
    ])
    return { ...projectSession, course }
  }
})
const session = sessionQuery.data
defineExpose({ initQuery: sessionQuery })

useRegisterFeedbackContextProvider(() => {
  const editor = projectQuery.data.value
  if (editor == null) return null
  return { signal: editor.editing.getSignal(), collect: () => ({ project: editor.project }) }
})
const tutorial = useTutorial()
const lesson = computed(() => {
  const current = session.value
  const course = current?.course
  const { owner, name } = current?.project.metadata ?? {}
  if (course?.kind !== 'guided' || owner == null || name == null) return null
  if (!course.lessons.includes(stringifyProjectFullName(owner, name))) return null
  return { owner, name, courseID: course.id }
})
const { fn: learn, isLoading: isStartingLesson } = useMessageHandle(
  async () => {
    if (lesson.value != null) await tutorial.startLesson(lesson.value)
  },
  { en: 'Failed to preview lesson', zh: '无法预览这节课' }
)

const project = computed(() => projectQuery.data.value?.project ?? null)
useInvalidateCourseLessons(project)
usePageTitle(() => {
  const title = project.value?.metadata.displayName ?? props.projectData.metadata.displayName
  return [
    { en: title, zh: title },
    { en: 'Lesson editor', zh: '编辑这节课' }
  ]
})
function validateGuidedLessonEntrypoint(value: string): LocaleMessage | null {
  if (value === '') return { en: 'Enter a starting path', zh: '请输入起始地址' }
  if (value.startsWith('/')) {
    try {
      if (new URL(value, window.location.origin).origin === window.location.origin) return null
    } catch {
      // An invalid URL gets the same form error as an external one.
    }
  }
  return { en: 'Enter an XBuilder path starting with /', zh: '请输入以 / 开头的 XBuilder 站内路径' }
}

const entrypointError = computed(() =>
  project.value == null ? null : validateGuidedLessonEntrypoint(project.value.entrypoint)
)
</script>

<template>
  <EditorContextProvider v-if="session != null" :key="session.project.metadata.id" :context="session"
    ><EditorPageLayout class="h-full min-h-0">
      <LessonProjectEditorNavbar
        :project="session.project"
        :editing="session.editing"
        :history="session.history"
        :course="session.course"
      >
        <template #actions>
          <UIButton
            v-if="lesson != null"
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
              :value="session.project.entrypoint"
              :placeholder="$t({ en: 'e.g., /editor/owner/project', zh: '例如 /editor/owner/project' })"
              @update:value="session.project.setEntrypoint($event)"
            />
            <span v-if="entrypointError != null" class="text-red-main" role="status">{{ $t(entrypointError) }}</span>
          </label>
          <label class="flex flex-col gap-1 text-sm">
            <span>{{ $t({ en: 'Prompt for Copilot', zh: 'Copilot 提示词' }) }}</span>
            <UITextInput
              v-radar="{ name: 'prompt-input', desc: 'Instructions Copilot follows when guiding the learner' }"
              type="textarea"
              :rows="12"
              :value="session.project.prompt"
              @update:value="session.project.setPrompt($event)"
            />
          </label>
        </UICard>
      </main> </EditorPageLayout
  ></EditorContextProvider>
</template>
