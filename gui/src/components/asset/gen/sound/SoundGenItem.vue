<script lang="ts" setup>
import { computed } from 'vue'
import { useMessageHandle } from '@/utils/exception'
import { useI18n } from '@/utils/i18n'
import type { SoundGen } from '@/models/game/gen/sound-gen'
import { UIBlockItemTitle } from '@/components/ui'
import { useGameEditorState } from '@/components/editor/game/GameEditorStateProvider.vue'
import CornerMenu from '@/components/editor/game/common/CornerMenu.vue'
import RemoveMenuItem from '@/components/editor/game/common/corner-menu-item/RemoveMenuItem.vue'
import GenItem from '../common/GenItem.vue'
import soundSVG from '../common/sound.svg?raw'
import { DEFAULT_SOUND_TITLES } from './options'

const props = defineProps<{
  gen: SoundGen
}>()

const emit = defineEmits<{
  click: []
}>()

const { t } = useI18n()
const editorState = useGameEditorState()
const activeGen = computed(() => props.gen[props.gen.mode])
const generateState = computed(() => editorState.genState.getGenerateState(activeGen.value))
const title = computed(() => activeGen.value.getTitle(t(DEFAULT_SOUND_TITLES[props.gen.mode])))

const handleRemove = useMessageHandle(
  async () => {
    const action = { name: { en: 'Remove sound generation', zh: '删除声音生成任务' } }
    await editorState.history.doAction(action, () => {
      void editorState.genState.cancelSoundGen(props.gen)
      editorState.project.removeSoundGen(props.gen.id)
    })
  },
  { en: 'Failed to remove sound generation', zh: '删除声音生成任务失败' }
).fn
</script>

<template>
  <GenItem
    v-radar="{
      name: 'sound-generation-item',
      desc: `Click to view generation settings and results for sound '${title}'`,
      attrs: { name: title }
    }"
    :loading="generateState.status === 'running'"
    :highlight="generateState.status === 'finished'"
    :placeholder="soundSVG"
    @click="emit('click')"
  >
    <UIBlockItemTitle :title="title">{{ title }}</UIBlockItemTitle>
    <template #operations>
      <CornerMenu>
        <RemoveMenuItem
          v-radar="{ name: 'remove', desc: 'Click to remove the sound generation' }"
          @click="handleRemove"
        />
      </CornerMenu>
    </template>
  </GenItem>
</template>
