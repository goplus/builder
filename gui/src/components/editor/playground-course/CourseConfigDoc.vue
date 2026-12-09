<script setup lang="ts">
/** The course root's document: the course settings stored in `index.json`. */
import { computed, onUnmounted } from 'vue'
import { withTimeout } from '@/utils/disposable'
import { Cancelled, DefaultException, useMessageHandle } from '@/utils/exception'
import { useI18n } from '@/utils/i18n'
import type { PlaygroundCourseProject } from '@/models/playground-course/project'
import { UIButton, UITextInput, useMessage } from '@/components/ui'
import { useCopilot } from '@/components/copilot/context'
import type { Action, History } from '@/components/editor/common/history'
import { buildCourseCopilotContextPrompt } from './copilot/course-context'

const props = defineProps<{
  /** The author's working copy of the Tutorial project. */
  project: PlaygroundCourseProject
  /** The course's own history, which records every change made here. */
  history: History
}>()

// Typing in one field is recorded as one step, as long as nothing else is done in between.
const editInEditorPathAction: Action = {
  name: { en: "Update learner's initial view", zh: '修改学习者初始视图' },
  mergeable: true
}
const editCopilotContextAction: Action = {
  name: { en: 'Update Copilot context', zh: '修改 Copilot 上下文' },
  mergeable: true
}

const { t } = useI18n()
const m = useMessage()
const copilot = useCopilot()

async function generateCopilotContext(signal: AbortSignal) {
  const { metadata, files } = await props.project.export(signal)
  const prompt = await buildCourseCopilotContextPrompt(metadata.displayName || metadata.name || '', files, signal)
  const result = await withTimeout(150 * 1000, (signal) => copilot.generateTextResponse(prompt, signal), signal)
  const context = result.trim()
  if (context === '') throw new DefaultException({ en: 'Copilot returned no text', zh: 'Copilot 未返回文本' })
  return context
}

// Aborted on unmount: the result of a request that outlives this document must never be written into the course.
let generateController: AbortController | null = null

const handleGenerateCopilotContext = useMessageHandle(
  async () => {
    const controller = new AbortController()
    generateController = controller
    const { signal } = controller
    // Remember what the author had when the request started; a result only replaces that exact text.
    const contextBefore = props.project.config.copilotContext
    try {
      const copilotContext = await m.withLoading(
        generateCopilotContext(signal),
        t({ en: 'Generating Copilot context...', zh: '生成 Copilot 上下文中...' })
      )
      // Never write a result that arrived after the document was left (belt and braces next to the abort).
      signal.throwIfAborted()
      // The inputs are disabled while generating, so a changed value means another path edited the course
      // meanwhile; refuse to overwrite it silently.
      if (props.project.config.copilotContext !== contextBefore) {
        throw new DefaultException({
          en: 'The Copilot context changed while generating, so the generated text was not applied',
          zh: '生成期间 Copilot 上下文已被修改，生成结果未应用'
        })
      }
      await props.history.doAction({ name: { en: 'Generate Copilot context', zh: '生成 Copilot 上下文' } }, () =>
        props.project.setConfig({ copilotContext })
      )
    } catch (error) {
      // Whatever a layer turned the abort into, an aborted generation is a cancellation, not a failure.
      if (signal.aborted) throw new Cancelled('unmounted')
      throw error
    } finally {
      if (generateController === controller) generateController = null
    }
  },
  { en: 'Failed to generate Copilot context', zh: '生成 Copilot 上下文失败' }
)

// The inputs are locked while generating so the result cannot race an edit.
const generating = computed(() => handleGenerateCopilotContext.isLoading.value)

onUnmounted(() => {
  generateController?.abort(new Cancelled('unmounted'))
})
</script>

<template>
  <div class="flex h-full flex-col gap-4 overflow-y-auto p-3 text-sm">
    <label class="flex flex-col gap-1">
      <span class="text-grey-700">{{
        $t({ en: "Learner's initial view (path inside the Project Editor)", zh: '学习者初始视图（工程编辑器内路径）' })
      }}</span>
      <UITextInput
        v-radar="{
          name: 'initial-editor-path-input',
          desc: 'Input for the in-editor path opened when the course starts'
        }"
        :value="project.config.inEditorPath"
        :disabled="generating"
        placeholder="/sprites/Lita/code"
        @update:value="(v) => history.doAction(editInEditorPathAction, () => project.setConfig({ inEditorPath: v }))"
      />
    </label>
    <!-- Fills the remaining height, from 10 rows (`rows`) up to 30 rows (670px plus the 24px heading); below 10 rows the
         document scrolls. -->
    <label class="flex max-h-[694px] flex-1 flex-col gap-1">
      <span class="text-grey-700">{{ $t({ en: 'Copilot context', zh: 'Copilot 上下文' }) }}</span>
      <UITextInput
        v-radar="{ name: 'copilot-context-input', desc: 'Input for the course-author-provided Copilot instructions' }"
        class="flex-1"
        type="textarea"
        :rows="10"
        :value="project.config.copilotContext"
        :disabled="generating"
        @update:value="
          (v) => history.doAction(editCopilotContextAction, () => project.setConfig({ copilotContext: v }))
        "
      />
    </label>
    <UIButton
      v-radar="{
        name: 'generate-copilot-context-button',
        desc: 'Click to generate the Copilot context from the current course content'
      }"
      type="secondary"
      size="small"
      :loading="generating"
      @click="handleGenerateCopilotContext.fn"
    >
      {{ $t({ en: 'Generate with Copilot', zh: '用 Copilot 生成' }) }}
    </UIButton>
  </div>
</template>
