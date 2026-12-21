<script setup lang="ts">
import { UIModalDialog, UIModalOverlayClose, useConfirmDialog } from '@/components/ui'
import { useI18n } from '@/utils/i18n'
import { useMessageHandle } from '@/utils/exception'
import { Backdrop } from '@/models/game/backdrop'
import type { GameProject } from '@/models/game/project'
import BackdropGenComp from './BackdropGen.vue'
import { useWatchResult } from '@/utils/utils'
import { initBackdropGen } from '../modal'

const props = defineProps<{
  visible: boolean
  project: GameProject
}>()

const emit = defineEmits<{
  resolved: [Backdrop]
  cancelled: []
}>()

const i18n = useI18n()
const confirm = useConfirmDialog()

const gen = useWatchResult(
  () => props.project,
  (_, onCleanup) => initBackdropGen(onCleanup)
)

const handleModalClose = useMessageHandle(
  async () => {
    await confirm({
      title: i18n.t({ zh: '退出背景生成？', en: 'Exit backdrop generation?' }),
      content: i18n.t({
        zh: '当前内容不会被保存，确定要退出吗？',
        en: 'Current progress will not be saved. Are you sure to exit?'
      }),
      confirmText: i18n.t({ en: 'Exit', zh: '退出' })
    })
    emit('cancelled')
  },
  { en: 'Failed to exit modal', zh: '退出失败' }
).fn
</script>

<template>
  <UIModalDialog
    :radar="{ name: 'backdrop-generation-modal', desc: 'Modal for backdrop generation' }"
    style="width: 1076px; height: 800px"
    :visible="visible"
    mask-closable
    @update:visible="handleModalClose"
  >
    <header class="flex-none h-14 flex items-center justify-between border-b border-grey-400 px-6">
      <h2 class="text-xl text-title">{{ $t({ zh: '生成背景', en: 'Backdrop Generator' }) }}</h2>
      <UIModalOverlayClose class="close" @click="handleModalClose" />
    </header>

    <BackdropGenComp
      v-if="gen != null"
      class="flex-[1_1_0] min-h-0"
      :gen="gen"
      :project="project"
      library-search-enabled
      @resolved="emit('resolved', $event)"
    />
  </UIModalDialog>
</template>
