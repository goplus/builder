<script setup lang="ts">
import MarkdownView from '@/components/common/markdown-vue/MarkdownView'

defineProps<{ value: string }>()
</script>

<template>
  <MarkdownView class="lesson-markdown flex flex-col gap-4 text-base/6 text-grey-900" :value="value" />
</template>

<style scoped>
/* TODO: Extract shared Markdown styles for reuse across MarkdownView consumers. */
.lesson-markdown :deep(h1),
.lesson-markdown :deep(h2),
.lesson-markdown :deep(h3) {
  color: var(--ui-color-title);
  font-weight: 500;
  font-size: 1.25em;
}
.lesson-markdown :deep(ul) {
  padding-left: 1.5em;
  list-style: disc;
}
.lesson-markdown :deep(ol) {
  padding-left: 1.5em;
  list-style: decimal;
}
.lesson-markdown :deep(strong) {
  font-weight: bold;
}
.lesson-markdown :deep(a) {
  color: var(--ui-color-turquoise-500);
  text-decoration: underline;
}
.lesson-markdown :deep(code) {
  font-family: var(--ui-font-family-code);
}
.lesson-markdown :deep(:not(pre) > code) {
  padding: 2px 4px;
  border: 1px solid var(--ui-color-grey-500);
  border-radius: 4px;
  background: var(--ui-color-grey-300);
  font-size: 0.92em;
  overflow-wrap: anywhere;
}
.lesson-markdown :deep(pre) {
  overflow-x: auto;
  padding: 12px;
  border-radius: 8px;
  background: var(--ui-color-grey-300);
}
.lesson-markdown :deep(blockquote) {
  padding-left: 12px;
  border-left: 2px solid var(--ui-color-grey-800);
}
</style>
