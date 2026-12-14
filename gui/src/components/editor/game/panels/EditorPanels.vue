<template>
  <div v-show="running.mode !== 'debug'" class="flex-[1_1_0] flex gap-xl">
    <template v-for="panel in stageFirst ? ['stage', 'sprites'] : ['sprites', 'stage']" :key="panel">
      <UICard
        v-if="panel === 'stage'"
        v-radar="{
          name: 'stage-panel',
          desc: 'Panel for stage of the project, with quick entries to widgets, sounds and backdrops tabs'
        }"
        class="flex-none"
      >
        <StagePanel :fixed-scrollbar="stageFirst" />
      </UICard>
      <UICard
        v-else
        v-radar="{ name: 'sprites-panel', desc: 'Panel containing sprites for the project' }"
        class="flex-[1_1_0] min-w-0 flex"
      >
        <SpritesPanel :fixed-scrollbar="stageFirst" />
      </UICard>
    </template>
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
import { useEditorCtx } from '@/components/editor/game/EditorContextProvider.vue'
import SpritesPanel from './sprite/SpritesPanel.vue'
import StagePanel from './stage/StagePanel.vue'
import ConsolePanel from './ConsolePanel.vue'

defineProps<{ stageFirst: boolean }>()

const editorCtx = useEditorCtx()
const running = computed(() => editorCtx.state.runtime.running)
</script>
