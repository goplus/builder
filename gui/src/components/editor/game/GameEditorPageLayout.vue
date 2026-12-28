<script setup lang="ts">
import EditorPageLayout from '@/components/common/EditorPageLayout.vue'
import GameEditorStateProvider from './GameEditorStateProvider.vue'
import type { GameEditorState } from './editor-state'

defineProps<{ state: GameEditorState }>()
</script>

<template>
  <GameEditorStateProvider :state="state">
    <EditorPageLayout class="min-h-full">
      <slot name="navbar" />
      <main class="flex min-w-0 flex-[1_1_0] gap-xl p-4 pt-2">
        <slot />
      </main>
    </EditorPageLayout>
  </GameEditorStateProvider>
</template>
