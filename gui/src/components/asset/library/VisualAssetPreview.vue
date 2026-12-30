<script setup lang="ts">
import { computed, ref } from 'vue'
import { useQueryV2 } from '@/utils/query'
import { getRenderableImageUrl } from '@/utils/img-rendering'
import { AssetType, type AssetData } from '@/apis/asset'
import { asset2Backdrop, asset2Sprite } from '@/models/game/common/asset'
import { UIButton, UIError, UILoading, UIModalClose, UIModalDialog } from '@/components/ui'
import CheckerboardBackground from '@/components/editor/game/sprite/CheckerboardBackground.vue'
import SpriteContentPreview from './SpriteContentPreview.vue'

const props = defineProps<{ asset: AssetData; inline?: boolean; review?: boolean; poster?: string }>()
const emit = defineEmits<{ progress: [seen: number, total: number] }>()
const fullSize = ref(false)
const backdrop = computed(() => props.asset.type === AssetType.Backdrop)
const placeholderHeight = computed(() => {
  if (!props.inline) return 'min-h-48'
  return backdrop.value ? 'min-h-64' : 'min-h-48 tablet:min-h-44'
})
const { data, isLoading, error, refetch } = useQueryV2({
  queryKey: () => [props.asset.id, props.asset.filesHash, props.asset.displayName],
  queryFn: async ({ signal }) => {
    if (props.poster) return { image: props.poster }
    if (backdrop.value) {
      const background = await asset2Backdrop(props.asset)
      return { image: await getRenderableImageUrl(background.img, signal) }
    }
    const sprite = await asset2Sprite(props.asset)
    sprite.disposeOnSignal(signal)
    if (sprite.animations.length || sprite.costumes.length > 1) return { sprite }
    if (!sprite.defaultCostume) throw new Error('Missing sprite costume')
    if (props.inline) return { sprite }
    return { image: await getRenderableImageUrl(sprite.defaultCostume.img, signal) }
  },
  failureSummaryMessage: { zh: '加载预览失败', en: 'Failed to load preview' }
})
</script>

<template>
  <UIError v-if="error" :class="placeholderHeight" :retry="refetch">{{ $t(error.userMessage) }}</UIError>
  <div v-else-if="isLoading" class="flex items-center justify-center" :class="placeholderHeight"><UILoading /></div>
  <SpriteContentPreview
    v-else-if="data?.sprite"
    :key="data.sprite.id"
    :sprite="data.sprite"
    :review="review"
    :inline-title="inline ? asset.displayName : undefined"
    @progress="(seen, total) => emit('progress', seen, total)"
  />
  <div
    v-else-if="data?.image"
    class="relative flex items-center justify-center overflow-hidden rounded-lg border border-grey-400 bg-grey-200"
    :class="inline ? 'h-64' : 'h-48'"
  >
    <CheckerboardBackground v-if="!backdrop" class="absolute inset-0" />
    <img
      :src="data.image"
      :alt="asset.displayName"
      class="relative size-full object-contain [image-rendering:pixelated]"
      :class="{ 'p-5': !backdrop }"
    />
    <UIButton
      v-if="!inline"
      v-radar="{ name: 'inspect-image', label: $t({ zh: '查看大图', en: 'Enlarge' }), desc: 'Inspect the full image' }"
      class="absolute! right-3 bottom-3"
      shape="circle"
      type="white"
      icon="enterFullScreen"
      @click="fullSize = true"
    />
    <UIModalDialog
      class="relative"
      :visible="fullSize"
      :size="backdrop ? 'large' : 'small'"
      @update:visible="fullSize = false"
    >
      <CheckerboardBackground v-if="!backdrop" class="absolute inset-0" />
      <div class="relative" :class="{ 'p-10': !backdrop }">
        <img
          :src="data.image"
          :alt="asset.displayName"
          class="block w-full [image-rendering:pixelated]"
          @load="emit('progress', 1, 1)"
        />
      </div>
      <UIModalClose class="absolute top-3 right-3 bg-white" @click="fullSize = false" />
    </UIModalDialog>
  </div>
</template>
