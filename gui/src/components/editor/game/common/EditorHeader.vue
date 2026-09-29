<!-- Header for Sprite/Sound/Stage Editor -->

<script setup lang="ts">
import { inject, type Ref } from 'vue'

const runActions = inject<Ref<HTMLElement | null> | null>('editor-run-actions', null)
</script>

<template>
  <div class="h-12 flex items-center justify-between border-b border-grey-400 pr-md">
    <div class="min-w-0 overflow-x-auto [scrollbar-width:none]"><slot></slot></div>
    <div class="extra flex flex-none items-center gap-2">
      <div id="editor-run-actions" ref="runActions" class="flex items-center gap-2"></div>
      <slot name="extra"></slot>
    </div>
  </div>
</template>
