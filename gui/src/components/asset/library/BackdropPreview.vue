<template>
  <UIImg class="backdrop-preview" :src="imgSrc" :loading="imgLoading" size="cover" />
</template>

<script setup lang="ts">
import { useAsyncComputedLegacy } from '@/utils/utils'
import { useRenderableImageUrl } from '@/utils/img-rendering'
import type { AssetData } from '@/apis/asset'
import { asset2Backdrop } from '@/models/game/common/asset'
import { Backdrop } from '@/models/game/backdrop'
import { UIImg } from '@/components/ui'

const props = defineProps<{
  backdrop: Backdrop | AssetData
}>()

const backdrop = useAsyncComputedLegacy(async () => {
  if (props.backdrop instanceof Backdrop) return props.backdrop
  return asset2Backdrop(props.backdrop)
})
const [imgSrc, imgLoading] = useRenderableImageUrl(() => backdrop.value?.img)
</script>
