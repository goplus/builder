<script setup lang="ts">
import { ref } from 'vue'
import { useMessageHandle } from '@/utils/exception'
import { useWatchResult } from '@/utils/utils'
import { AssetType } from '@/apis/asset'
import type { Sound } from '@/models/game/sound'
import { SoundGen } from '@/models/game/gen/sound-gen'
import { UIModalDialog, UIModalClose } from '@/components/ui'
import { useGameEditorState } from '@/components/editor/game/GameEditorStateProvider.vue'
import { initGen, useLeaveGen, type GenHelpers } from '../modal'
import SoundGenComp from './SoundGen.vue'

const props = defineProps<{
  visible: boolean
  gen?: SoundGen | null
  helpers: GenHelpers
}>()

const emit = defineEmits<{
  resolved: [Sound]
  cancelled: []
}>()

const { genState } = useGameEditorState()

const gen = useWatchResult(
  () => props.gen,
  (gen, onCleanup) => gen ?? initGen(new SoundGen(), genState, props.helpers, onCleanup)
)

const modalRef = ref<InstanceType<typeof UIModalDialog> | null>(null)
const leaveGen = useLeaveGen(modalRef, () => props.helpers)

const handleModalClose = useMessageHandle(
  async () => {
    await leaveGen(AssetType.Sound, gen.value)
    emit('cancelled')
  },
  { zh: '退出失败', en: 'Failed to exit modal' }
).fn
</script>

<template>
  <UIModalDialog
    ref="modalRef"
    style="width: 1076px; height: min(800px, calc(100dvh - 32px))"
    :visible="visible"
    :radar="{ name: 'sound-generation-modal', desc: 'Modal for generating sounds and character voiceovers' }"
    mask-closable
    @update:visible="handleModalClose"
  >
    <header class="flex-none h-14 flex items-center justify-between border-b border-grey-400 px-6">
      <h2 class="text-xl text-title">
        {{ $t({ zh: '生成声音', en: 'Sound Generator' }) }}
      </h2>
      <UIModalClose class="close" @click="handleModalClose" />
    </header>

    <SoundGenComp
      v-if="gen != null"
      class="flex-[1_1_0] min-h-0"
      :gen="gen"
      :collapsible="helpers.isPersisted(gen)"
      library-search-enabled
      @collapse="handleModalClose"
      @resolved="emit('resolved', $event)"
    />
  </UIModalDialog>
</template>
