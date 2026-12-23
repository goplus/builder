<script setup lang="ts">
import type { GenState } from '@/components/editor/game/gen'
import { ref } from 'vue'
import { useMessageHandle } from '@/utils/exception'
import { useI18n } from '@/utils/i18n'
import { useWatchResult } from '@/utils/utils'
import type { Sprite } from '@/models/game/sprite'
import { SpriteGen as SpriteGenModel } from '@/models/game/gen/sprite-gen'
import type { GameProject } from '@/models/game/project'
import { UIModalDialog, UIModalClose, useConfirmDialog } from '@/components/ui'
import { initSpriteGen, type GenHelpers } from '../modal'
import SpriteGenPhaseSettings from './SpriteGenPhaseSettings.vue'
import SpriteGenComp from './SpriteGen.vue'

const props = defineProps<{
  visible: boolean
  project: GameProject
  gen?: SpriteGenModel | null
  genState: GenState
  helpers: GenHelpers
}>()

const emit = defineEmits<{
  resolved: [result: { sprite: Sprite | SpriteGenModel; generated: boolean }]
  cancelled: []
}>()

const i18n = useI18n()
const confirm = useConfirmDialog()

const gen = useWatchResult(
  () => [props.gen, props.project] as const,
  ([gen, project], onCleanup) => {
    if (gen != null) return gen
    return initSpriteGen(project, onCleanup)
  }
)

const modalRef = ref<InstanceType<typeof UIModalDialog> | null>(null)

async function collapseGen() {
  const transformOrigin = await props.helpers.getPos(gen.value)
  if (modalRef.value != null && transformOrigin != null) {
    modalRef.value.setTransformOrigin(transformOrigin)
  }
  emit('cancelled')
}

const handleModalClose = useMessageHandle(
  async () => {
    if (!props.helpers.isPersisted(gen.value)) {
      // If the gen is not persisted, closing the modal means dropping the current gen,
      // which may cause data loss, so we should confirm with the user.
      await confirm({
        title: i18n.t({ zh: '退出精灵生成？', en: 'Exit sprite generation?' }),
        content: i18n.t({
          zh: '当前内容不会被保存，确定要退出吗？',
          en: 'Current progress will not be saved. Are you sure to exit?'
        }),
        confirmText: i18n.t({ en: 'Exit', zh: '退出' })
      })
      emit('cancelled')
    } else {
      // If the gen is already persisted, we can simply collapse the modal without worrying about data loss.
      return collapseGen()
    }
  },
  { en: 'Failed to exit modal', zh: '退出失败' }
).fn
</script>

<template>
  <UIModalDialog
    ref="modalRef"
    :radar="{ name: 'sprite-generation-modal', desc: 'Modal for sprite generation' }"
    style="width: 1076px; max-width: calc(100vw - 32px); height: 800px; max-height: calc(100dvh - 32px)"
    :visible="visible"
    mask-closable
    @update:visible="handleModalClose"
  >
    <header class="min-h-14 flex-none flex items-center justify-between gap-4 border-b border-grey-400 px-6">
      <h2 class="text-xl text-title">{{ $t({ zh: '生成精灵', en: 'Sprite Generator' }) }}</h2>
      <UIModalClose class="close" @click="handleModalClose" />
    </header>

    <SpriteGenComp
      v-if="props.gen != null"
      :key="gen.id"
      :gen-state="genState"
      class="flex-[1_1_0] min-h-0"
      :gen="gen"
      :project="project"
      library-search-enabled
      @collapse="collapseGen"
      @resolved="emit('resolved', { sprite: $event, generated: false })"
    />
    <SpriteGenPhaseSettings
      v-else
      class="flex-[1_1_0] min-h-0"
      :gen="gen"
      library-search-enabled
      @resolved="emit('resolved', $event)"
    />
  </UIModalDialog>
</template>
