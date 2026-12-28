<script setup lang="ts">
import { ref } from 'vue'
import { useMessageHandle } from '@/utils/exception'
import { useI18n } from '@/utils/i18n'
import { useWatchResult } from '@/utils/utils'
import { AssetType } from '@/apis/asset'
import type { Sound } from '@/models/game/sound'
import type { SoundGen } from '@/models/game/gen/sound-gen'
import { UIModalDialog, UIModalClose, useConfirmDialog } from '@/components/ui'
import { useGameEditorState } from '@/components/editor/game/GameEditorStateProvider.vue'
import { initSoundGen, useCollapseTarget, type GenHelpers } from '../modal'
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

const i18n = useI18n()
const confirm = useConfirmDialog()
const { genState } = useGameEditorState()

const gen = useWatchResult(
  () => props.gen,
  (gen, onCleanup) => gen ?? initSoundGen(genState, props.helpers, onCleanup)
)

const modalRef = ref<InstanceType<typeof UIModalDialog> | null>(null)
const setCollapseTarget = useCollapseTarget(modalRef, () => props.helpers)

const handleModalClose = useMessageHandle(
  async () => {
    if (props.helpers.isPersisted(gen.value)) {
      await setCollapseTarget(AssetType.Sound, gen.value)
    } else {
      await confirm({
        title: i18n.t({ zh: '退出声音生成？', en: 'Exit sound generation?' }),
        content: i18n.t({
          zh: '当前内容不会被保存，确定要退出吗？',
          en: 'Current progress will not be saved. Are you sure to exit?'
        }),
        confirmText: i18n.t({ zh: '退出', en: 'Exit' })
      })
    }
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
