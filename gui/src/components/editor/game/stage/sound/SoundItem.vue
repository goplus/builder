<script setup lang="ts">
import { computed } from 'vue'
import { useFileUrl } from '@/utils/file'
import { useMessageHandle } from '@/utils/exception'
import { Sound } from '@/models/game/sound'
import { UIEditorSoundItem } from '@/components/ui'
import { useRenameSound } from '@/components/asset'
import {
  SaveAssetToLibraryMenuItem,
  RenameMenuItem,
  RemoveMenuItem,
  DuplicateMenuItem
} from '@/components/editor/game/common/'
import CornerMenu from '../../common/CornerMenu.vue'
import { useGameEditorState } from '../../GameEditorStateProvider.vue'
import SoundPlayer from './SoundPlayer.vue'

const props = withDefaults(
  defineProps<{
    sound: Sound
    selectable?: false | { selected: boolean }
    /** `operable: true` means the backdrop can be published & removed */
    operable?: boolean
  }>(),
  {
    selectable: false,
    operable: false
  }
)

const [audioSrc] = useFileUrl(() => props.sound.file)

const editorState = useGameEditorState()

const radarNodeMeta = computed(() => {
  const desc = props.selectable ? 'Click to select the sound and view more options' : ''
  return { name: 'sound-item', desc, attrs: { name: props.sound.name } }
})

const { fn: handleDuplicate } = useMessageHandle(
  async () => {
    const sound = props.sound
    const action = { name: { en: `Duplicate sound ${sound.name}`, zh: `复制声音 ${sound.name}` } }
    await editorState.history.doAction(action, () => {
      const newSound = sound.clone()
      editorState.project.addSoundAfter(newSound, sound.id)
      editorState.selectSound(newSound.id)
    })
  },
  {
    en: 'Failed to duplicate sound',
    zh: '复制声音失败'
  }
)

const handleRemove = useMessageHandle(
  async () => {
    const name = props.sound.name
    const action = { name: { en: `Remove sound ${name}`, zh: `删除声音 ${name}` } }
    await editorState.history.doAction(action, () => editorState.project.removeSound(props.sound.id))
  },
  {
    en: 'Failed to remove sound',
    zh: '删除声音失败'
  }
).fn

const renameSound = useRenameSound()
const { fn: handleRename } = useMessageHandle(() => renameSound(props.sound), {
  en: 'Failed to rename sound',
  zh: '重命名声音失败'
})
</script>

<template>
  <UIEditorSoundItem v-radar="radarNodeMeta" :audio-src="audioSrc" :name="sound.name" :selectable="selectable">
    <template #player>
      <SoundPlayer :src="audioSrc" />
    </template>
    <CornerMenu v-if="operable && selectable && selectable.selected">
      <DuplicateMenuItem
        v-radar="{ name: 'duplicate', desc: 'Click to duplicate the sound' }"
        @click="handleDuplicate"
      />
      <RenameMenuItem v-radar="{ name: 'rename', desc: 'Click to rename the sound' }" @click="handleRename" />
      <SaveAssetToLibraryMenuItem :item="sound" />
      <RemoveMenuItem v-radar="{ name: 'remove', desc: 'Click to remove the sound' }" @click="handleRemove" />
    </CornerMenu>
  </UIEditorSoundItem>
</template>
