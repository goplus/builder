<script lang="ts">
export type { SoundGenMode } from '@/models/game/gen/sound-gen'
</script>

<script setup lang="ts">
import { ref } from 'vue'
import { useMessageHandle } from '@/utils/exception'
import { useI18n } from '@/utils/i18n'
import { stopCurrentPlayer } from '@/utils/player-registry'
import { useWatchResult } from '@/utils/utils'
import type { SoundGenMode } from '@/models/game/gen/sound-gen'
import type { GameProject } from '@/models/game/project'
import type { Sound } from '@/models/game/sound'
import { UIModal, UIModalClose, useConfirmDialog } from '@/components/ui'
import { initSoundGen } from '../modal'
import SoundGenComp from './SoundGen.vue'

const props = withDefaults(
  defineProps<{
    visible: boolean
    project: GameProject
    initialMode?: SoundGenMode
    librarySearchEnabled?: boolean
  }>(),
  {
    initialMode: 'sound',
    librarySearchEnabled: true
  }
)

const emit = defineEmits<{
  resolved: [Sound]
  cancelled: []
}>()

const i18n = useI18n()
const confirm = useConfirmDialog()
const soundGenRef = ref<InstanceType<typeof SoundGenComp> | null>(null)

const gen = useWatchResult(
  () => props.project,
  (_, onCleanup) => initSoundGen(onCleanup, props.initialMode)
)

const handleModalClose = useMessageHandle(
  async (visible = false) => {
    if (visible || soundGenRef.value?.isAdopting) return
    stopCurrentPlayer()
    if (gen.value?.hasUnsavedWork) {
      await confirm({
        title: i18n.t({ zh: '退出声音生成？', en: 'Exit sound generation?' }),
        content: i18n.t({
          zh: '退出后，这次输入的内容和已生成的声音都不会保存。',
          en: "If you exit, your input and any sounds generated here won't be saved."
        }),
        confirmText: i18n.t({ zh: '退出', en: 'Exit' })
      })
      if (soundGenRef.value?.isAdopting) return
    }
    emit('cancelled')
  },
  { zh: '退出失败', en: 'Failed to exit modal' }
)
</script>

<template>
  <UIModal
    style="width: 1076px; height: min(800px, calc(100dvh - 32px))"
    :visible="visible"
    :radar="{ name: 'sound-generation-modal', desc: 'Modal for generating sounds and character voiceovers' }"
    mask-closable
    @update:visible="handleModalClose.fn"
  >
    <header class="flex-none h-14 flex items-center justify-between border-b border-grey-400 px-6">
      <h2 class="text-xl text-title">
        {{ $t({ zh: '生成声音', en: 'Sound Generator' }) }}
      </h2>
      <UIModalClose class="close" @click="handleModalClose.fn(false)" />
    </header>

    <SoundGenComp
      v-if="gen != null"
      ref="soundGenRef"
      class="flex-[1_1_0] min-h-0"
      :gen="gen"
      :project="project"
      :library-search-enabled="librarySearchEnabled"
      @resolved="emit('resolved', $event)"
    />
  </UIModal>
</template>
