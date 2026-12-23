<template>
  <UIFormDialog
    :radar="{ name: 'load-from-scratch-modal', desc: 'Modal for importing assets from Scratch' }"
    :title="$t({ en: 'Import assets from Scratch', zh: '从 Scratch 项目文件导入素材' })"
    :visible="visible"
    style="width: 928px"
    @update:visible="emit('cancelled')"
  >
    <LoadFromScratch
      :history="history"
      :signal="signal"
      :project="project"
      :scratch-assets="exportedScratchAssets"
      @imported="(imported) => emit('resolved', imported)"
    />
  </UIFormDialog>
</template>
<script setup lang="ts">
import type { History } from '@/components/editor/common/history'
import type { GameProject } from '@/models/game/project'
import { useModalSignal, UIFormDialog } from '@/components/ui'
import type { ExportedScratchAssets } from '@/utils/scratch'
import type { AssetModel } from '@/models/game/common/asset'
import LoadFromScratch from './LoadFromScratch.vue'

const props = defineProps<{
  history: History
  project: GameProject
  exportedScratchAssets: ExportedScratchAssets
  visible: boolean
}>()

const signal = useModalSignal(props)
const emit = defineEmits<{
  cancelled: []
  resolved: [AssetModel[]]
}>()
</script>
