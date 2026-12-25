<template>
  <EditorItemDetail :name="costume.name" @rename="emit('rename')">
    <div class="relative mx-auto w-full max-w-160 flex-1 overflow-hidden rounded-sm">
      <UIImg class="h-full w-full" :src="imgSrc" :loading="imgLoading" />
    </div>
  </EditorItemDetail>
</template>

<script setup lang="ts">
import { useRenderableImageUrl } from '@/utils/img-rendering'
import type { Costume } from '@/models/game/costume'
import { UIImg } from '@/components/ui'
import EditorItemDetail from '../common/EditorItemDetail.vue'

const props = defineProps<{
  costume: Costume
}>()

const emit = defineEmits<{
  rename: []
}>()

const [imgSrc, imgLoading] = useRenderableImageUrl(() => props.costume.img)
</script>
