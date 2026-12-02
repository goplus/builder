<template>
  <UIEmpty v-if="sounds.length === 0" size="extra-large">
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
        <AddSoundMenu :state="state" @generate="handleGenerate" />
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
    <template #add-options>
      <AddSoundMenu :state="state" @generate="handleGenerate" />
    </template>
    <template #detail>
      <SoundDetail v-if="state.selected != null" :sound="state.selected" />
    </template>
  </EditorList>
</template>
<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { UIEmpty, UIButton, UIDropdown, UIIcon } from '@/components/ui'
import { useMessageHandle } from '@/utils/exception'
import { useAddSoundByGeneration, useAddSoundBySpeechSynthesis } from '@/components/asset'
import { useEditorCtx } from '../../EditorContextProvider.vue'
import { SoundsEditorState } from './sounds-editor-state'
import EditorList from '../../common/EditorList.vue'
import SoundItem from './SoundItem.vue'
import SoundDetail from './SoundDetail.vue'
import AddSoundMenu from './AddSoundMenu.vue'

const props = defineProps<{
  state: SoundsEditorState
}>()

const editorCtx = useEditorCtx()
const sounds = computed(() => editorCtx.project.sounds)

const addSoundByGeneration = useAddSoundByGeneration()
const handleGenerate = useMessageHandle(
  async () => {
    const sound = await addSoundByGeneration(editorCtx.project)
    props.state.select(sound.id)
  },
  { en: 'Failed to generate sound', zh: '生成声音失败' }
).fn

const addSoundBySpeechSynthesis = useAddSoundBySpeechSynthesis()
const handleSpeechSynthesis = useMessageHandle(
  async () => {
    const sound = await addSoundBySpeechSynthesis(editorCtx.project)
    props.state.select(sound.id)
  },
  { en: 'Failed to synthesize speech', zh: '语音合成失败' }
).fn

const router = useRouter()
onMounted(async () => {
  const { params, query } = router.currentRoute.value
  if (params.ownerNameInput !== '~demo' || params.projectNameInput !== 'sound-lab') return
  if (query.generateSound != null) {
    const nextQuery = { ...query }
    delete nextQuery.generateSound
    await router.replace({ query: nextQuery })
    await handleGenerate()
  } else if (query.synthesizeSpeech != null) {
    const nextQuery = { ...query }
    delete nextQuery.synthesizeSpeech
    await router.replace({ query: nextQuery })
    await handleSpeechSynthesis()
  }
})

const handleSorted = useMessageHandle(
  async (oldIdx: number, newIdx: number) => {
    const action = { name: { en: 'Update sound order', zh: '更新声音顺序' } }
    await editorCtx.state.history.doAction(action, () => editorCtx.project.moveSound(oldIdx, newIdx))
  },
  {
    en: 'Failed to update sound order',
    zh: '更新声音顺序失败'
  }
).fn
</script>
