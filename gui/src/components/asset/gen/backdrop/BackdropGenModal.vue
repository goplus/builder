<script setup lang="ts">
import { ref } from 'vue'
import { useMessageHandle } from '@/utils/exception'
import { useI18n } from '@/utils/i18n'
import { useWatchResult } from '@/utils/utils'
import { AssetType } from '@/apis/asset'
import type { Backdrop } from '@/models/game/backdrop'
import type { BackdropGen } from '@/models/game/gen/backdrop-gen'
import { UIModalDialog, UIModalClose, useConfirmDialog } from '@/components/ui'
import { useGameEditorState } from '@/components/editor/game/GameEditorStateProvider.vue'
import { initBackdropGen, useCollapseTarget, type GenHelpers } from '../modal'
import BackdropGenComp from './BackdropGen.vue'
import { useBackdropGenDraft } from './draft'

const props = defineProps<{
  visible: boolean
  gen?: BackdropGen | null
  helpers: GenHelpers
}>()

const emit = defineEmits<{
  resolved: [Backdrop]
  cancelled: []
}>()

const i18n = useI18n()
const confirm = useConfirmDialog()
const { genState } = useGameEditorState()

const gen = useWatchResult(
  () => props.gen,
  (gen, onCleanup) => gen ?? initBackdropGen(genState, props.helpers, onCleanup)
)
const draft = useBackdropGenDraft(() => gen.value)

const modalRef = ref<InstanceType<typeof UIModalDialog> | null>(null)
const setCollapseTarget = useCollapseTarget(modalRef, () => props.helpers)

const handleModalClose = useMessageHandle(
  async () => {
    if (props.helpers.isPersisted(gen.value)) {
      await setCollapseTarget(AssetType.Backdrop, gen.value)
    } else {
      await confirm({
        title: i18n.t({ zh: '退出背景生成？', en: 'Exit backdrop generation?' }),
        content: i18n.t({
          zh: '当前内容不会被保存，确定要退出吗？',
          en: 'Current progress will not be saved. Are you sure to exit?'
        }),
        confirmText: i18n.t({ en: 'Exit', zh: '退出' })
      })
    }
    emit('cancelled')
  },
  { en: 'Failed to exit modal', zh: '退出失败' }
).fn
</script>

<template>
  <UIModalDialog
    ref="modalRef"
    :radar="{ name: 'backdrop-generation-modal', desc: 'Modal for backdrop generation' }"
    style="width: 1076px; height: 800px"
    :visible="visible"
    mask-closable
    @update:visible="handleModalClose"
  >
    <header class="flex-none h-14 flex items-center justify-between border-b border-grey-400 px-6">
      <h2 class="text-xl text-title">{{ $t({ zh: '生成背景', en: 'Backdrop Generator' }) }}</h2>
      <UIModalClose class="close" @click="handleModalClose" />
    </header>

    <BackdropGenComp
      v-if="draft != null"
      class="flex-[1_1_0] min-h-0"
      :gen="gen"
      :draft="draft"
      :collapsible="helpers.isPersisted(gen)"
      library-search-enabled
      @collapse="handleModalClose"
      @resolved="emit('resolved', $event)"
    />
  </UIModalDialog>
</template>
