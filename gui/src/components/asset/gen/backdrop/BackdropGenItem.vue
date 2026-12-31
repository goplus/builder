<script lang="ts" setup>
import { computed } from 'vue'
import type { BackdropGen } from '@/models/game/gen/backdrop-gen'
import { UIBlockItemTitle } from '@/components/ui'
import { useGameEditorState } from '@/components/editor/game/GameEditorStateProvider.vue'
import CornerMenu from '@/components/editor/game/common/CornerMenu.vue'
import RemoveMenuItem from '@/components/editor/game/common/corner-menu-item/RemoveMenuItem.vue'
import GenItem from '../common/GenItem.vue'
import backdropSVG from '../common/backdrop.svg?raw'

const props = defineProps<{
  gen: BackdropGen
}>()

const emit = defineEmits<{
  click: []
  remove: []
}>()

const editorState = useGameEditorState()
const generateState = computed(() => editorState.genState.getGenerateState(props.gen))
</script>

<template>
  <GenItem
    v-radar="{
      name: 'backdrop-generation-item',
      desc: `Click to view generation settings and preview for backdrop '${gen.name}'`,
      attrs: { name: gen.name }
    }"
    :loading="generateState.status === 'running'"
    :highlight="generateState.status === 'finished'"
    :placeholder="backdropSVG"
    @click="emit('click')"
  >
    <UIBlockItemTitle :title="gen.name">{{ gen.name }}</UIBlockItemTitle>
    <template #operations>
      <CornerMenu>
        <RemoveMenuItem
          v-radar="{ name: 'remove', desc: 'Click to remove the backdrop generation' }"
          @click="emit('remove')"
        />
      </CornerMenu>
    </template>
  </GenItem>
</template>
