<template>
  <UIButton
    v-radar="{ name: 'format-button', desc: 'Click to format the code' }"
    type="white"
    :loading="handleFormat.isLoading.value"
    @click="handleFormat.fn"
  >
    {{ $t({ en: 'Format', zh: '格式化' }) }}
  </UIButton>
</template>

<script setup lang="ts">
import { useMessageHandle } from '@/utils/exception'
import { UIButton } from '@/components/ui'
import { getTextDocumentId, useCodeEditor } from '@/components/xgo-code-editor'
import { useEditorState } from '@/components/editor/common/EditorStateProvider.vue'

const props = defineProps<{
  codeFilePath: string
}>()

const editorState = useEditorState()
const codeEditor = useCodeEditor()
const handleFormat = useMessageHandle(
  () =>
    editorState.history.doAction({ name: { en: 'Format code', zh: '格式化代码' } }, () =>
      codeEditor.formatTextDocument(getTextDocumentId(props.codeFilePath))
    ),
  {
    en: 'Failed to format, please check the code',
    zh: '格式化失败，请检查代码'
  }
)
</script>
