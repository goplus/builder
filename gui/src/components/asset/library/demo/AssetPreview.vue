<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from '@/utils/i18n'
import { AssetType } from '@/apis/asset'
import { UIIcon } from '@/components/ui'
import VisualAssetPreview from '../VisualAssetPreview.vue'
import { toAsset, type Sample } from './model'

const props = defineProps<{ sample: Sample; review?: boolean }>()
const emit = defineEmits<{ progress: [seen: number, total: number] }>()
const { t } = useI18n()
const asset = computed(() => toAsset(props.sample, t(props.sample.name)))
</script>

<template>
  <div
    v-if="sample.type === AssetType.Sound"
    class="flex h-48 flex-col items-center justify-center gap-6 rounded-lg border border-grey-400 bg-grey-200 px-5"
  >
    <UIIcon type="sound" class="size-14 text-primary-600" />
    <audio
      v-radar="{ name: 'audio-preview', label: $t(sample.name), desc: 'Listen to the sound' }"
      class="w-full"
      :src="sample.frames[0]"
      controls
      preload="metadata"
      @ended="emit('progress', 1, 1)"
    />
  </div>
  <VisualAssetPreview
    v-else
    :asset="asset"
    :review="review"
    :poster="!sample.asset && sample.frames.length === 1 ? sample.frames[0] : undefined"
    @progress="(seen, total) => emit('progress', seen, total)"
  />
</template>
