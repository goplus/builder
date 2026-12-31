<script setup lang="ts">
import { useTemplateRef, watch } from 'vue'
import { AssetType, type AssetData } from '@/apis/asset'
import { UIButton, UIIcon } from '@/components/ui'
import BackdropPreview from './BackdropPreview.vue'
import SpritePreview from './SpritePreview.vue'

const props = defineProps<{ assets: AssetData[]; current: AssetData | null }>()
const emit = defineEmits<{ preview: [asset: AssetData]; remove: [asset: AssetData] }>()
const list = useTemplateRef<HTMLElement>('list')

watch(
  () => props.current,
  () => list.value?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }),
  { flush: 'post' }
)
</script>

<template>
  <ul
    ref="list"
    class="flex min-w-0 flex-1 items-center gap-3 overflow-x-auto overscroll-contain scroll-px-2 pl-1 pr-2 py-2"
  >
    <li v-for="asset in assets" :key="asset.id" class="relative shrink-0">
      <button
        v-radar="{
          name: 'selected-asset',
          attrs: { name: asset.displayName },
          label: $t({ en: `View ${asset.displayName}`, zh: `查看${asset.displayName}` }),
          desc: 'View a selected asset without changing the selection'
        }"
        type="button"
        :aria-current="asset.id === current?.id"
        :title="asset.displayName"
        class="flex h-9 min-w-9 cursor-pointer items-center justify-center gap-1 rounded-md border p-1"
        :class="
          asset.id === current?.id ? 'border-primary-main bg-primary-200' : 'border-grey-400 bg-white hover:bg-grey-300'
        "
        @click="emit('preview', asset)"
      >
        <SpritePreview v-if="asset.type === AssetType.Sprite" :sprite="asset" class="size-7" />
        <BackdropPreview v-else-if="asset.type === AssetType.Backdrop" :backdrop="asset" class="size-7 rounded-sm" />
        <template v-else>
          <UIIcon type="sound" class="size-4" />
          <span class="max-w-20 truncate">{{ asset.displayName }}</span>
        </template>
      </button>
      <UIButton
        v-radar="{
          name: 'remove-selection',
          attrs: { name: asset.displayName },
          label: $t({ en: `Deselect ${asset.displayName}`, zh: `取消选择${asset.displayName}` }),
          desc: 'Remove this asset from the selection'
        }"
        type="white"
        shape="circle"
        size="small"
        icon="close"
        class="absolute! -top-2 -right-2 size-5!"
        @click="emit('remove', asset)"
      />
    </li>
  </ul>
</template>
