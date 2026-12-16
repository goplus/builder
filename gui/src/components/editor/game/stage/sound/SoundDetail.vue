<template>
  <div class="min-h-0 w-full flex-[1_1_0] overflow-y-auto">
    <div
      class="min-h-full flex flex-col gap-6 px-5 py-6"
      style="padding-bottom: calc(1.5rem + var(--editor-console-safe-area, 0px))"
    >
      <div class="flex flex-col items-center">
        <div class="flex items-center gap-2 text-title">
          <AssetName>{{ sound.name }}</AssetName>
          <UIIcon
            v-radar="{ name: 'rename-sound', desc: 'Click to rename the sound' }"
            class="cursor-pointer text-grey-900 hover:text-grey-800 active:text-grey-1000"
            :title="$t({ en: 'Rename', zh: '重命名' })"
            type="edit"
            @click="handleNameEdit"
          />
        </div>
        <div class="text-grey-700 leading-4.5">
          {{ formattedTrimmedDuration || '&nbsp;' }}
        </div>
      </div>
      <WaveformPlayer
        ref="waveformPlayerRef"
        v-model:range="audioRange"
        style="height: 222px"
        :audio-src="audioUrl || undefined"
        :gain="gain"
        @progress="handleProgress"
        @stop="handleStop"
        @play="handlePlay"
      />
      <div class="flex">
        <PlayControl
          class="flex-none"
          :playing="playing"
          :play-handler="handlePlayClick"
          :loading="audioLoading"
          @stop="handleStopClick"
        />
        <VolumeSlider class="mx-6 flex-[0_1_438px]" :value="gain" @update:value="handleGainUpdate" />
        <div class="flex-[1_1_0]" />
        <div v-if="isDeveloperMode || editing" class="flex-none flex items-center gap-2">
          <UIButton
            v-if="isDeveloperMode"
            v-radar="{ name: 'adapt-audio-button', desc: 'Click to adapt the current sound file' }"
            type="neutral"
            :loading="handleAdaptAudio.isLoading.value"
            @click="handleAdaptAudio.fn"
          >
            {{ $t({ en: 'Adapt audio', zh: '适配音频' }) }}
          </UIButton>
          <template v-if="editing">
            <UIButton
              v-radar="{ name: 'cancel-button', desc: 'Click to cancel sound editing' }"
              type="neutral"
              @click="handleResetEdit"
            >
              {{ $t({ en: 'Cancel', zh: '取消' }) }}
            </UIButton>
            <UIButton
              v-radar="{ name: 'save-button', desc: 'Click to save sound edits' }"
              type="green"
              :loading="handleSave.isLoading.value"
              @click="handleSave.fn"
            >
              {{ $t({ en: 'Save', zh: '保存' }) }}
            </UIButton>
          </template>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { isDeveloperMode } from '@/utils/developer-mode'
import { useFileUrl } from '@/utils/file'
import { stripExt } from '@/utils/path'
import { useMessageHandle } from '@/utils/exception'
import { formatDuration, useAudioDuration } from '@/utils/audio'
import { adaptAudio } from '@/utils/spx'
import { fromBlob } from '@/models/common/file'
import type { Sound } from '@/models/game/sound'
import { UIIcon, UIButton } from '@/components/ui'
import { useRenameSound } from '@/components/asset'
import AssetName from '@/components/asset/AssetName.vue'
import { useEditorCtx } from '../../EditorContextProvider.vue'
import PlayControl, { type Playing } from '../../common/PlayControl.vue'
import VolumeSlider from './VolumeSlider.vue'
import { WaveformPlayer } from './waveform'

const props = defineProps<{
  sound: Sound
}>()

const editorCtx = useEditorCtx()
const renameSound = useRenameSound()

const handleNameEdit = useMessageHandle(() => renameSound(props.sound), {
  en: 'Failed to rename sound',
  zh: '重命名声音失败'
}).fn

const waveformPlayerRef = ref<InstanceType<typeof WaveformPlayer> | null>(null)
const gain = ref(1)
const audioRange = ref({ left: 0, right: 1 })

const editing = computed(() => audioRange.value.left !== 0 || audioRange.value.right !== 1 || gain.value !== 1)

const playing = ref<Playing | null>(null)
const [audioUrl, audioLoading] = useFileUrl(() => props.sound.file)

const handleResetEdit = () => {
  gain.value = 1
  audioRange.value = { left: 0, right: 1 }
}

watch(audioUrl, handleResetEdit)

const { duration } = useAudioDuration(() => audioUrl.value)
const formattedTrimmedDuration = computed(() => {
  if (duration.value === null) return ''
  const { left, right } = audioRange.value
  return formatDuration(duration.value * (right - left))
})

async function handlePlayClick() {
  if (waveformPlayerRef.value == null) return
  waveformPlayerRef.value.play()
}

function handlePlay() {
  playing.value = { progress: 0 }
}

function handleStopClick() {
  waveformPlayerRef.value?.stop()
  playing.value = null
}

function handleStop() {
  playing.value = null
}

function handleProgress(value: number) {
  if (playing.value == null) return
  playing.value.progress = Math.max(playing.value.progress, value)
}

const handleGainUpdate = (v: number) => {
  gain.value = v
  waveformPlayerRef.value?.play()
}

const handleAdaptAudio = useMessageHandle(
  async () => {
    const sound = props.sound
    const sourceFile = sound.file
    const newFile = await adaptAudio(sourceFile)
    if (newFile === sourceFile) return

    const sname = sound.name
    const action = { name: { en: `Adapt sound ${sname}`, zh: `适配声音 ${sname}` } }
    await editorCtx.state.history.doAction(action, () => sound.setFile(newFile))
  },
  {
    en: 'Failed to adapt audio',
    zh: '适配音频失败'
  }
)

const handleSave = useMessageHandle(
  async () => {
    if (waveformPlayerRef.value == null) return
    if (!editing.value) {
      return
    }

    const blob = await waveformPlayerRef.value.exportWav()
    const newFileName = stripExt(props.sound.file.name) + '.wav'
    const newFile = fromBlob(newFileName, blob)
    const sname = props.sound.name
    const action = { name: { en: `Update sound ${sname}`, zh: `修改声音 ${sname}` } }
    await editorCtx.state.history.doAction(action, () => props.sound.setFile(newFile))
  },
  {
    en: 'Failed to save sound',
    zh: '保存声音失败'
  }
)
</script>
