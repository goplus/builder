<script setup lang="ts">
import { useMessageHandle } from '@/utils/exception'
import { mainLessonFilePath } from '@/models/playground-lesson/project'
import { CodeEditorUI, getTextDocumentId, useCodeEditor } from '@/components/xgo-code-editor'
import { UIButton } from '@/components/ui'

const editor = useCodeEditor()

const handleFormat = useMessageHandle(
  () =>
    editor.history.doAction({ name: { en: 'Format code', zh: '格式化代码' } }, () =>
      editor.formatTextDocument(getTextDocumentId(mainLessonFilePath))
    ),
  { en: 'Failed to format, please check the code', zh: '格式化失败，请检查代码' }
)
</script>

<template>
  <div class="flex justify-end border-b border-dividing-line-2 p-2">
    <UIButton
      v-radar="{ name: 'format-button', desc: 'Click to format the lesson program' }"
      type="white"
      :loading="handleFormat.isLoading.value"
      @click="handleFormat.fn"
    >
      {{ $t({ en: 'Format', zh: '格式化' }) }}
    </UIButton>
  </div>
  <CodeEditorUI :code-file-path="mainLessonFilePath" :api-reference-enabled="false" />
</template>
