<script lang="ts">
// Restored code suggestions are still readable outside a Game editor.
const savedChange = defineAsyncComponent(() => import('../editor/game/copilot/CodeChange.vue'))
const savedLink = defineAsyncComponent(() => import('../editor/game/copilot/CodeLink'))

function getComponents(copilot: Copilot): Components {
  const customComponents: Record<string, Component> = {}
  const customRawComponents: Record<string, Component> = {}

  copilot.getCustomElements().forEach((tool) => {
    if (tool.isRaw) {
      customRawComponents[tool.tagName] = tool.component
      return
    }
    customComponents[tool.tagName] = tool.component
  })
  customRawComponents['code-change'] ??= savedChange
  customComponents['code-link'] ??= savedLink
  return {
    codeBlock: copilot.markdownElements.codeBlock ?? CodeBlock,
    custom: customComponents,
    customRaw: customRawComponents
  }
}

export function findCustomComponentUsages(value: string, copilot: Copilot) {
  const components = getComponents(copilot)
  return fccu({ value, components })
}
</script>

<script setup lang="ts">
import { computed, defineAsyncComponent, type Component } from 'vue'
import MarkdownView, {
  findCustomComponentUsages as fccu,
  type Components
} from '@/components/common/markdown-vue/MarkdownView'
import CodeBlock from './markdown-elements/CodeBlock.vue'
import { useCopilot } from './context'
import type { Copilot } from './copilot'

defineProps<{
  value: string
}>()

const copilot = useCopilot()
const components = computed(() => getComponents(copilot))

// TODO: prevent html node rendering before complete
</script>

<template>
  <MarkdownView class="markdown-view" :value="value" :components="components" />
</template>

<style scoped>
.markdown-view {
  display: flex;
  flex-direction: column;
  gap: 1em;

  font-size: 13px;
  line-height: 1.7;
  color: inherit;
}

.markdown-view :deep(h1, h2, h3, h4, h5, h6) {
  margin: 1em 0;
  color: var(--ui-color-title);
}

.markdown-view :deep(h1) {
  font-size: 20px;
  line-height: 1.4;
}

.markdown-view :deep(h2) {
  font-size: 16px;
  line-height: 1.625;
}

.markdown-view :deep(h3) {
  font-size: 14px;
  line-height: 1.57143;
}

.markdown-view :deep(h4, h5, h6) {
  font-size: 13px;
  line-height: 1.69231;
}

.markdown-view :deep(ul),
.markdown-view :deep(ol) {
  display: flex;
  flex-direction: column;
  padding-left: 1.5em;
  gap: 8px;
}

.markdown-view :deep(ul) {
  list-style: square;
}

.markdown-view :deep(ol) {
  list-style: decimal;
}

.markdown-view :deep(li > *:not(:last-child)) {
  margin-bottom: 8px;
}

.markdown-view :deep(a) {
  color: var(--ui-color-turquoise-500);
  text-decoration: underline;
}

.markdown-view :deep(a:hover) {
  color: var(--ui-color-turquoise-400);
}

.markdown-view :deep(a:active) {
  color: var(--ui-color-turquoise-600);
}

.markdown-view :deep(blockquote) {
  position: relative;
  padding-left: 20px;
}

.markdown-view :deep(blockquote::before) {
  content: '';
  position: absolute;
  left: 9px;
  top: 0;
  width: 2px;
  height: 100%;
  border-radius: 1px;
  background-color: var(--ui-color-grey-800);
}

.markdown-view :deep(code) {
  font-family: var(--ui-font-family-code);
}

.markdown-view :deep(:not(pre) > code) {
  /* TODO: keep consistent with component `UICode` */
  font-size: 0.92em;
  line-height: 2;
  padding: 2px 4px;
  border-radius: 4px;
  border: 1px solid var(--ui-color-grey-500);
  background: var(--ui-color-grey-300);
  word-break: break-word;
  overflow-wrap: break-word;
}

.markdown-view :deep(table) {
  width: 100%;
  border-collapse: separate;
  border-spacing: 0;
  overflow: hidden;
  border: 1px solid var(--ui-color-grey-500);
  border-radius: 12px;
  line-height: 1.69231;
}

.markdown-view :deep(thead) {
  background: var(--ui-color-grey-300);
}

.markdown-view :deep(th),
.markdown-view :deep(td) {
  padding: 8px 12px;
  text-align: left;
  vertical-align: top;
  border-right: 1px solid var(--ui-color-grey-500);
  border-bottom: 1px solid var(--ui-color-grey-500);
  word-break: break-word;
  overflow-wrap: break-word;
}

.markdown-view :deep(th) {
  font-weight: bold;
}

.markdown-view :deep(tr > :last-child) {
  border-right: none;
}

.markdown-view :deep(tbody tr:last-child > *) {
  border-bottom: none;
}

.markdown-view :deep(strong) {
  font-weight: bold;
}
</style>
