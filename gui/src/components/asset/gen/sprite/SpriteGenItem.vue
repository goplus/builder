<script lang="ts" setup>
import { computed } from 'vue'
import type { SpriteGen } from '@/models/game/gen/sprite-gen'
import { UIBlockItemTitle } from '@/components/ui'
import { useGameEditorState } from '@/components/editor/game/GameEditorStateProvider.vue'
import GenItem from '../common/GenItem.vue'
import spriteSVG from '../common/sprite.svg?raw'
const props = defineProps<{
  gen: SpriteGen
}>()

const editorState = useGameEditorState()

const isLoading = computed(() => {
  const { costumes, animations } = props.gen
  return (
    costumes.some((g) => editorState.genState.isBusy(g)) ||
    animations.some((g) => editorState.genState.isBusy(g)) ||
    [props.gen.contentPreparingState.status, props.gen.imagesGenState.status, props.gen.enrichState.status].includes(
      'running'
    )
  )
})
const highlight = computed(() => props.gen.contentPreparingState.status === 'finished')
</script>

<template>
  <GenItem
    v-radar="{
      name: 'sprite-generation-item',
      desc: `Click to view generation phase details for sprite '${gen.settings.name}'`,
      attrs: { name: gen.settings.name }
    }"
    :loading="isLoading"
    :highlight="highlight"
    :placeholder="spriteSVG"
  >
    <UIBlockItemTitle :title="gen.settings.name">{{ gen.settings.name }}</UIBlockItemTitle>
  </GenItem>
</template>
