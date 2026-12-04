<script setup lang="ts">
import { nextTick, shallowRef } from 'vue'
import { composeQuery, useQueryV2 } from '@/utils/query'
import { untilNotNull } from '@/utils/utils'
import { useCopilot } from '@/components/copilot/context'
import { type Monaco, CodeEditor, DocumentBase, XGoLSPClient, useProvideCodeEditor } from '@/components/xgo-code-editor'
import { useEditorCtx } from '../EditorContextProvider.vue'
import * as spxDefinitionsByName from './document-base'
import './document-base/helpers'
import { keys as spxKeyDefinitions } from './document-base/key'
import { SpxCodeEditorProject } from './spx-project'
import CodeEditorInitializer from './CodeEditorInitializer.vue'

const props = defineProps<{
  monaco: Monaco
}>()

const copilot = useCopilot()
const editorCtx = useEditorCtx()

const codeEditorQuery = useQueryV2({
  queryFn: async ({ signal }) => {
    const monaco = props.monaco
    const state = editorCtx.state
    // Defer construction until after the query has tracked its inputs.
    await nextTick()
    signal.throwIfAborted()

    initializedEditor.value = null
    const { project: spxProject, history } = state
    const project = new SpxCodeEditorProject(spxProject, history)
    const lspClient = new XGoLSPClient(project)
    lspClient.disposeOnSignal(signal)
    lspClient.onPropertyRenamed(({ target, oldName, newName }) => {
      for (const widget of spxProject.stage.widgets) {
        if (widget.type === 'monitor' && widget.target === target && widget.variableName === oldName) {
          widget.setVariableName(newName)
        }
      }
    })
    lspClient.init()

    const documentBase = new DocumentBase([...Object.values(spxDefinitionsByName), ...spxKeyDefinitions])
    const editor = new CodeEditor({
      project,
      history,
      copilot,
      monaco,
      lspClient,
      documentBase,
      presetPackages: { spx: project.classFramework.pkgPaths[0] }
    })
    editor.disposeOnSignal(signal)
    return editor
  },
  failureSummaryMessage: { en: 'Failed to initialize code editor', zh: '初始化代码编辑器失败' }
})
const codeEditor = codeEditorQuery.data
useProvideCodeEditor(codeEditor)

const initializedEditor = shallowRef<CodeEditor | null>(null)
const initQuery = useQueryV2({
  queryFn: async (ctx) => {
    const editor = await composeQuery(ctx, codeEditorQuery)
    return untilNotNull(() => (initializedEditor.value === editor ? editor : null), ctx.signal)
  }
})
defineExpose({ initQuery })
</script>

<template>
  <CodeEditorInitializer v-if="codeEditor != null" :code-editor="codeEditor" @ready="initializedEditor = $event" />
  <slot v-if="codeEditor != null"></slot>
</template>
