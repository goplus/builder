<template>
  <UIBackdropItem
    :img-src="imgSrc"
    :img-loading="!imgSrc || imgLoading"
    :name="asset.displayName"
    :selectable="{ selected }"
  >
    <UICornerIcon v-show="selected" size="large" type="check" />
  </UIBackdropItem>
</template>

<script setup lang="ts">
import { UIBackdropItem, UICornerIcon } from '@/components/ui'
import { useRenderableImageUrl } from '@/utils/img-rendering'
import type { AssetData } from '@/apis/asset'
import { asset2Backdrop } from '@/models/game/common/asset'
import { useAsyncComputedLegacy } from '@/utils/utils'

const props = defineProps<{
  asset: AssetData
  selected: boolean
}>()

const backdrop = useAsyncComputedLegacy(() => asset2Backdrop(props.asset))
const [imgSrc, imgLoading] = useRenderableImageUrl(() => backdrop.value?.img)
</script>
