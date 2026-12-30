<template>
  <UIEmpty v-if="sounds.length === 0 && soundGens.length === 0" size="extra-large">
    {{ $t({ en: 'No sounds', zh: '没有声音' }) }}
    <template #op>
      <UIDropdown trigger="click">
        <template #trigger>
          <UIButton v-radar="{ name: 'add-sound-button', desc: 'Click to add a sound' }" type="neutral" size="large">
            <template #icon>
              <UIIcon type="plus" />
            </template>
            {{ $t({ en: 'Add sound', zh: '添加声音' }) }}
          </UIButton>
        </template>
        <AddSoundMenu :state="state" />
      </UIDropdown>
    </template>
  </UIEmpty>
  <EditorList
    v-else
    v-radar="{ name: 'sounds-management', desc: 'Managing sounds' }"
    resource-type="sound"
    :sortable="{ list: sounds }"
    @sorted="handleSorted"
  >
    <SoundItem
      v-for="sound in sounds"
      :key="sound.id"
      :sound="sound"
      :selectable="{ selected: sound.id === state.selected?.id }"
      operable
      @click="state.select(sound.id)"
    />
    <template v-if="soundGens.length > 0" #gens>
      <SoundGenItem
        v-for="gen in soundGens"
        :key="gen.id"
        :ref="(el) => setGenItemRef(el, gen)"
        :gen="gen"
        operable
        @click="handleGenClick(gen)"
        @remove="handleRemoveGen(gen)"
      />
    </template>
    <template #add-options>
      <AddSoundMenu :state="state" />
    </template>
    <template #detail>
      <SoundDetail v-if="state.selected != null" :sound="state.selected" />
    </template>
  </EditorList>
</template>
<script setup lang="ts">
import { computed } from 'vue'
import { useMessageHandle } from '@/utils/exception'
import type { SoundGen } from '@/models/game/gen/sound-gen'
import { UIEmpty, UIButton, UIDropdown, UIIcon } from '@/components/ui'
import { useAddSoundByGen } from '@/components/asset'
import SoundGenItem from '@/components/asset/gen/sound/SoundGenItem.vue'
import { useGameEditorState } from '../../GameEditorStateProvider.vue'
import { useGenItemPos } from '../../use-gen-item-pos'
import { SoundsEditorState } from './sounds-editor-state'
import EditorList from '../../common/EditorList.vue'
import SoundItem from './SoundItem.vue'
import SoundDetail from './SoundDetail.vue'
import AddSoundMenu from './AddSoundMenu.vue'

const props = defineProps<{
  state: SoundsEditorState
}>()

const editorState = useGameEditorState()
const sounds = computed(() => editorState.project.sounds)
const soundGens = computed(() => editorState.project.soundGens)

const setGenItemRef = useGenItemPos((provider) => editorState.genState.registerSoundPosProvider(provider))

const addSoundByGen = useAddSoundByGen()
const handleGenClick = useMessageHandle(
  async (gen: SoundGen) => {
    const sound = await addSoundByGen(gen)
    props.state.select(sound.id)
  },
  { en: 'Failed to add generated sound', zh: '添加生成的声音失败' }
).fn

const handleRemoveGen = useMessageHandle(
  async (gen: SoundGen) => {
    const action = { name: { en: 'Remove sound generation', zh: '删除声音生成任务' } }
    await editorState.history.doAction(action, () => {
      void editorState.genState.cancelSoundGen(gen)
      editorState.project.removeSoundGen(gen.id)
    })
  },
  { en: 'Failed to remove sound generation', zh: '删除声音生成任务失败' }
).fn

const handleSorted = useMessageHandle(
  async (oldIdx: number, newIdx: number) => {
    const action = { name: { en: 'Update sound order', zh: '更新声音顺序' } }
    await editorState.history.doAction(action, () => editorState.project.moveSound(oldIdx, newIdx))
  },
  {
    en: 'Failed to update sound order',
    zh: '更新声音顺序失败'
  }
).fn
</script>
