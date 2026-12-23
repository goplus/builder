<script lang="ts">
import { z } from 'zod'
import { codeFilePathSchema } from '@/components/copilot/common'

export const tagName = 'code-change'

export const isRaw = true

export const description = 'Display a modification based on the existing code.'

export const detailedDescription = `Display a modification based on the existing code. For example,

<code-change file="NiuXiaoQi.spx" line="10" remove-line-count="2">
onClick => {
	say "Hello!"
}
</code-change>

will display a code change that removes line 10 & 11, then adds the new code content. The user can then apply the change by clicking the "Apply" button.`

export const attributes = z.object({
  file: codeFilePathSchema,
  line: z.string().describe('Position (line number) to do change, 1-based'),
  'remove-line-count': z.string().optional().describe('Line count to remove. No line will be removed if not provided')
})
</script>

<script setup lang="ts">
import { computed } from 'vue'
import { useSlotText } from '@/utils/vnode'
import { useMessageHandle } from '@/utils/exception'
import { useCopilot, useRoundCode } from '@/components/copilot/context'
import CodeView from '@/components/common/CodeView.vue'
import CodeLink from './CodeLink'
import CodeBlock from '@/components/copilot/markdown-elements/CodeBlock.vue'
import BlockWrapper from '@/components/copilot/markdown-elements/common/BlockWrapper.vue'
import BlockFooter from '@/components/copilot/markdown-elements/common/BlockFooter.vue'
import BlockActionBtn from '@/components/copilot/markdown-elements/common/BlockActionBtn.vue'

const props = defineProps<{
  /** Code file path, e.g., `NiuXiaoQi.spx` */
  file: string
  /** Position (line number) to do change */
  line: string
  /** Line count to remove. No line will be removed if not provided */
  removeLineCount?: string
}>()

const code = useRoundCode()
const copilot = useCopilot()
const codeHelperEnabled = computed(() => copilot.currentSession?.topic.codeHelperEnabled !== false)

const childrenText = useSlotText()
const codeToAdd = computed(() => {
  // strip leading line break to keep consistent with markdown code block
  let code = childrenText.value.replace(/^\n/, '')
  // add trailing line break, as the code is always inserted as lines
  if (!code.endsWith('\n')) code = code + '\n'
  return code
})

const endLine = computed(() => Number(props.line) + Number(props.removeLineCount ?? 0))
const target = computed(() => code()?.change(props.file, Number(props.line), Number(props.removeLineCount ?? 0)))
const handleApply = useMessageHandle(
  async () => {
    if (codeHelperEnabled.value) await target.value?.apply(codeToAdd.value)
  },
  { en: 'Failed to apply code change', zh: '应用代码更改失败' }
).fn
</script>

<template>
  <BlockWrapper v-if="target != null">
    <div class="p-2">
      <CodeLink :file="file" :range="`${line},1-${endLine},1`" />
    </div>
    <div class="min-w-0 overflow-x-auto pb-2 pl-2">
      <div class="min-w-fit">
        <!-- TODO: Consider using [transformerNotationDiff](https://shiki.style/packages/transformers#transformernotationdiff) instead -->
        <CodeView class="pr-2" mode="block" deletion>{{ target.original }}</CodeView>
        <CodeView class="pr-2" mode="block" addition>{{ codeToAdd }}</CodeView>
      </div>
    </div>
    <BlockFooter>
      <BlockActionBtn v-if="codeHelperEnabled && code()?.writable" icon="apply" @click="handleApply">
        {{ $t({ en: 'Apply', zh: '应用' }) }}
      </BlockActionBtn>
    </BlockFooter>
  </BlockWrapper>
  <div v-else>
    <span>{{ file }}:{{ line }}</span>
    <CodeBlock>{{ codeToAdd }}</CodeBlock>
  </div>
</template>
