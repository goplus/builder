<!--
  Shared layout for sprite resource details, used both while generating and after applying,
  so applying a generated costume or animation keeps its preview in place and at the same size.
-->

<script lang="ts">
/** Height of the controls area below an animation preview: 54px controls with a 4px gap. */
export const animationControlsHeight = 58

const maxPreviewWidth = 640
const previewHorizontalPadding = 48
const minPreviewSize = 80
</script>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useContentSize } from '@/utils/dom'
import type { Size } from '@/models/common'

const props = withDefaults(
  defineProps<{
    /** Natural size of the previewed media, or `null` to fill the available area. */
    mediaSize: Size | null
    /** Height reserved below the media inside the preview frame. */
    controlsHeight?: number
  }>(),
  {
    controlsHeight: 0
  }
)

const preview = ref<HTMLElement | null>(null)
const previewSize = useContentSize(preview)
watch(
  preview,
  (element) => {
    // Seed preview size before the first ResizeObserver notification to avoid an 80x80 first-frame flash.
    if (element != null && previewSize.value == null) {
      previewSize.value = { width: element.clientWidth, height: element.clientHeight }
    }
  },
  { immediate: true }
)

const frameStyle = computed(() => {
  const mediaSize = props.mediaSize
  if (mediaSize == null || mediaSize.width <= 0 || mediaSize.height <= 0) {
    return { width: '100%', maxWidth: `${maxPreviewWidth}px`, height: '100%' }
  }
  const { controlsHeight } = props
  const width = Math.max(
    minPreviewSize,
    Math.min(maxPreviewWidth, (previewSize.value?.width ?? 0) - previewHorizontalPadding)
  )
  const height = Math.max(minPreviewSize, (previewSize.value?.height ?? 0) - controlsHeight)
  const ratio = mediaSize.width / mediaSize.height
  return {
    width: `${Math.min(width, height * ratio)}px`,
    height: `${Math.min(height, width / ratio) + controlsHeight}px`
  }
})
</script>

<template>
  <div class="flex flex-[1_1_0] min-h-0 min-w-0 flex-col items-center gap-3 overflow-y-auto bg-grey-200 p-4">
    <div class="flex h-8 w-full flex-none items-center justify-between">
      <slot name="header"></slot>
    </div>
    <div ref="preview" class="flex w-full min-h-32 flex-[1_1_0] items-center justify-center">
      <div class="relative overflow-hidden rounded-md" :style="frameStyle">
        <slot></slot>
      </div>
    </div>
    <!-- Matches the minimum height of `SettingsInput` so applying a generation keeps its preview in place. -->
    <div class="w-full max-w-160 flex-none" style="min-height: 172px">
      <slot name="footer"></slot>
    </div>
  </div>
</template>
