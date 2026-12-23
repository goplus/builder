<template>
  <div v-show="running.mode !== 'debug'" class="flex-[1_1_0] flex gap-xl">
    <UICard
      v-radar="{
        name: 'stage-panel',
        desc: 'Panel for stage of the project, with quick entries to widgets, sounds and backdrops tabs'
      }"
      class="flex-none"
    >
      <StagePanel />
    </UICard>
    <UICard
      v-radar="{ name: 'sprites-panel', desc: 'Panel containing sprites for the project' }"
      class="flex-[1_1_0] min-w-0 flex"
    >
      <SpritesPanel />
    </UICard>
  </div>
  <ConsolePanel
    v-show="running.mode === 'debug'"
    v-radar="{
      name: 'console-panel',
      desc: 'Console panel showing runtime output and errors',
      visible: running.mode === 'debug'
    }"
    class="flex-[1_1_0]"
  />
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { UICard } from '@/components/ui'
import { useGameEditorContext } from '@/components/editor/game/EditorContextProvider.vue'
import SpritesPanel from './sprite/SpritesPanel.vue'
import StagePanel from './stage/StagePanel.vue'
import ConsolePanel from './ConsolePanel.vue'

const editorCtx = useGameEditorContext()
const running = computed(() => editorCtx.state.runtime.running)
</script>
