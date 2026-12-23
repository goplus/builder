<script setup lang="ts">
import { computed } from 'vue'
import { useMessageHandle } from '@/utils/exception'
import BaseCodeBlock from '@/components/copilot/markdown-elements/CodeBlock.vue'
import BlockActionBtn from '@/components/copilot/markdown-elements/common/BlockActionBtn.vue'
import { useCopilot } from '@/components/copilot/context'

defineProps<{
  language?: string
}>()

const copilot = useCopilot()
const codeHelperEnabled = computed(() => copilot.currentSession?.topic.codeHelperEnabled !== false)
const handleInsert = useMessageHandle(
  async (code: string) => {
    if (codeHelperEnabled.value) await copilot.codeOperations?.insert(code)
  },
  { en: 'Failed to insert code', zh: '插入代码失败' }
).fn
</script>

<template>
  <BaseCodeBlock :language="language">
    <slot></slot>
    <template #actions="{ code }">
      <BlockActionBtn
        v-if="codeHelperEnabled && copilot.codeOperations?.canInsert"
        icon="insert"
        @click="handleInsert(code)"
      >
        {{ $t({ en: 'Insert', zh: '插入' }) }}
      </BlockActionBtn>
    </template>
  </BaseCodeBlock>
</template>
