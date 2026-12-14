<script setup lang="ts">
import { UIImg } from '@/components/ui'
import CheckerboardBackground from '@/components/editor/game/sprite/CheckerboardBackground.vue'
import type { File } from '@/models/common/file'
import { useRenderableImageUrl } from '@/utils/img-rendering'

const props = defineProps<{
  file: File | null
}>()

const [fileUrl, fileUrlLoading] = useRenderableImageUrl(() => props.file)
</script>

<template>
  <div
    v-radar="{ name: 'image-preview', desc: 'Preview of the selected generated image' }"
    class="relative h-full w-full overflow-hidden rounded-sm"
  >
    <CheckerboardBackground class="absolute inset-0" />
    <UIImg class="h-full w-full" :src="fileUrl" :loading="fileUrlLoading" size="contain" />
  </div>
</template>
