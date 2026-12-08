<template>
  <EditorItemDetail :name="costume.name" @rename="emit('rename')">
    <div class="relative flex-1 overflow-hidden rounded-sm w-full">
      <UIImg class="h-full w-full" :src="imgSrc" :loading="imgLoading" />
    </div>
  </EditorItemDetail>
</template>

<script setup lang="ts">
import { UIImg } from '@/components/ui'
import { useRenderableImageUrl } from '@/utils/img-rendering'
import type { Costume } from '@/models/game/costume'
import EditorItemDetail from '../common/EditorItemDetail.vue'

const props = defineProps<{
  costume: Costume
}>()

const emit = defineEmits<{
  rename: []
}>()

const [imgSrc, imgLoading] = useRenderableImageUrl(() => props.costume.img)
</script>
