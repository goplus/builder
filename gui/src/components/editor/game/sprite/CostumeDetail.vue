<script setup lang="ts">
import { useRenderableImageUrl } from '@/utils/img-rendering'
import type { Costume } from '@/models/game/costume'
import type { Sprite } from '@/models/game/sprite'
import { UIImg } from '@/components/ui'
import EditorItemDetail from '../common/EditorItemDetail.vue'
import ImageEditWorkspace from '../common/image-edit/ImageEditWorkspace.vue'

const props = withDefaults(
  defineProps<{
    costume: Costume
    /** Owning sprite when rendered in the main editor; enables in-place AI editing. */
    sprite?: Sprite | null
  }>(),
  {
    sprite: null
  }
)

const emit = defineEmits<{
  rename: []
}>()

const [imgSrc, imgLoading] = useRenderableImageUrl(() => (props.sprite == null ? props.costume.img : null))
</script>

<template>
  <ImageEditWorkspace
    v-if="sprite != null"
    resource-type="costume"
    :target="costume"
    :sprite="sprite"
    @rename="emit('rename')"
  />
  <EditorItemDetail v-else :name="costume.name" @rename="emit('rename')">
    <div class="relative mx-auto w-full max-w-160 flex-1 overflow-hidden rounded-sm">
      <UIImg class="h-full w-full" :src="imgSrc" :loading="imgLoading" />
    </div>
  </EditorItemDetail>
</template>
