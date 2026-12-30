<script setup lang="ts">
import { AssetType } from '@/apis/asset'
import { UIIcon } from '@/components/ui'
import type { Sample } from './model'

defineProps<{ sample: Sample }>()
</script>

<template>
  <span class="flex shrink-0 items-center justify-center overflow-hidden rounded-md bg-grey-200">
    <UIIcon v-if="sample.type === AssetType.Sound" type="sound" class="size-1/2 text-primary-600" />
    <img
      v-else
      :src="sample.frames[0]"
      alt=""
      class="size-full [image-rendering:pixelated]"
      :class="sample.type === AssetType.Backdrop ? 'object-cover' : 'object-contain p-1'"
    />
  </span>
</template>
