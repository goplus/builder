<script setup lang="ts">
import { computed } from 'vue'
import { useMessageHandle } from '@/utils/exception'
import type { LocaleMessage } from '@/utils/i18n'
import { composeQuery, QueryMode, useQueryV2 } from '@/utils/query'
import { useRouteQueryParamStr } from '@/utils/route'
import { usePageTitle } from '@/utils/utils'
import { stringifyProjectFullName } from '@/apis/project'
import { FS } from '@/models/common/fs'
import type { CloudRecordWithLocalBackup } from '@/models/common/cloud/storage'
import { cloudKey } from '@/models/project'
import { GuidedLessonProject } from '@/models/guided-lesson/project'
import { useCourse } from '@/stores/course'
import { UIButton, UICard, UITextInput } from '@/components/ui'
import { useTutorial } from '@/components/tutorials/tutorial'
import LessonEditorPageLayout from '../common/lesson/LessonEditorPageLayout.vue'
import LessonProjectEditorNavbar from '../common/lesson/LessonProjectEditorNavbar.vue'
import { LessonEditorState } from '../common/lesson/editor-state'
import { useEditorPageNavigationGuard } from '../common/editor-page-navigation'
import { useCreateEditing } from '../common/editing'
import { useInvalidateCourseLessons } from '../common/lesson/lesson-editing'

defineOptions({ inheritAttrs: false })
const props = defineProps<{
  cloudRecord: CloudRecordWithLocalBackup
  inEditorPath: string | string[]
}>()
const createEditing = useCreateEditing()
const courseID = useRouteQueryParamStr('course', '')
const courseQuery = useCourse(() => courseID.value || null, { mode: QueryMode.Snapshot })
const editorStateQuery = useQueryV2({
  queryKey: () => [props.cloudRecord.data.id],
  queryFn: async (ctx) => {
    const { signal } = ctx
    signal.throwIfAborted()
    const { cloudRecord } = props
    const project = new GuidedLessonProject(new FS(), cloudKey(cloudRecord.data.id))
    project.disposeOnSignal(signal)
    const editing = createEditing(project, cloudRecord)
    editing.disposeOnSignal(signal)
    await editing.loadProject(ctx)
    editing.init()
    const editor = new LessonEditorState(project, editing, cloudRecord, courseQuery.data)
    editor.disposeOnSignal(signal)
    return editor
  },
  failureSummaryMessage: { en: 'Failed to load project', zh: '加载项目失败' }
})
useEditorPageNavigationGuard(() => editorStateQuery.data.value?.editing ?? null)
const initQuery = useQueryV2({
  queryFn: async (ctx) => {
    const [editor] = await Promise.all([composeQuery(ctx, editorStateQuery), composeQuery(ctx, courseQuery)])
    return editor
  }
})
const state = initQuery.data
const course = computed(() => state.value?.course)
defineExpose({ initQuery })

const tutorial = useTutorial()
const lesson = computed(() => {
  const { owner, name } = state.value?.cloudRecord?.data ?? {}
  if (course.value?.kind !== 'guided' || owner == null || name == null) return null
  if (!course.value.lessons.includes(stringifyProjectFullName(owner, name))) return null
  return { owner, name, courseID: course.value.id }
})
const { fn: learn, isLoading: isStartingLesson } = useMessageHandle(
  async () => {
    if (lesson.value != null) await tutorial.startLesson(lesson.value)
  },
  { en: 'Failed to preview lesson', zh: '无法预览这节课' }
)

const project = computed(() => editorStateQuery.data.value?.project ?? null)
useInvalidateCourseLessons(() => editorStateQuery.data.value?.cloudRecord ?? null)
usePageTitle(() => {
  const title = project.value?.displayName ?? props.cloudRecord.data.displayName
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
  <LessonEditorPageLayout v-if="state != null" :state="state">
    <LessonProjectEditorNavbar>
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
            :value="state.project.entrypoint"
            :placeholder="$t({ en: 'e.g., /editor/owner/project', zh: '例如 /editor/owner/project' })"
            @update:value="state.project.setEntrypoint($event)"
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
            @update:value="state.project.setPrompt($event)"
          />
        </label>
      </UICard>
    </main>
  </LessonEditorPageLayout>
</template>
