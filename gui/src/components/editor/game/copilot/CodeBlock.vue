<script setup lang="ts">
import { computed } from 'vue'
import { useMessageHandle } from '@/utils/exception'
import BaseCodeBlock from '@/components/copilot/markdown-elements/CodeBlock.vue'
import BlockActionBtn from '@/components/copilot/markdown-elements/common/BlockActionBtn.vue'
import { useCopilot } from '@/components/copilot/context'
import { useGameEditorState } from '../GameEditorStateProvider.vue'
import { useCodeEditor } from '../spx-code-editor'

defineProps<{
  language?: string
}>()

const editorState = useGameEditorState()
const codeEditor = useCodeEditor()
const copilot = useCopilot()
const codeHelperEnabled = computed(() => copilot.currentSession?.topic.codeHelperEnabled !== false)

const handleInsert = useMessageHandle(
  (code: string) => {
    const codeEditorUI = codeEditor.getAttachedUI()
    if (codeEditorUI == null) throw new Error('Code editor UI is not available')
    return editorState.history.doAction({ name: { en: 'Insert code', zh: '插入代码' } }, () =>
      codeEditorUI.insertBlockText(code)
    )
  },
  { en: 'Failed to insert code', zh: '插入代码失败' }
).fn
</script>

<template>
  <BaseCodeBlock :language="language">
    <slot></slot>
    <template #actions="{ code }">
      <BlockActionBtn v-if="codeHelperEnabled && !editorState.codeReadOnly" icon="insert" @click="handleInsert(code)">
        {{ $t({ en: 'Insert', zh: '插入' }) }}
      </BlockActionBtn>
    </template>
  </BaseCodeBlock>
</template>
