<script setup lang="ts">
import { onUnmounted, ref } from 'vue'
import { AssetType } from '@/apis/asset'
import { UIButton, UIIcon, UIModalDialog, UIModalClose } from '@/components/ui'
import type { Sample } from './model'

const props = defineProps<{ sample: Sample }>()
const emit = defineEmits<{ previewed: [] }>()
const fullSize = ref(false)
const playing = ref(false)
const frame = ref(0)
let timer: number
onUnmounted(() => window.clearInterval(timer))

function preview() {
  playing.value = true
  let tick = 0
  timer = window.setInterval(() => {
    tick++
    frame.value = tick % props.sample.frames.length
    if (tick === 15) {
      window.clearInterval(timer)
      playing.value = false
      emit('previewed')
      frame.value = 0
    }
  }, 100)
}
</script>
<template>
  <div class="flex flex-1 flex-col overflow-hidden rounded-lg border border-grey-400">
    <div
      v-if="sample.type === AssetType.Sound"
      class="flex min-h-56 flex-1 flex-col items-center justify-center gap-6 bg-primary-100 px-4"
    >
      <UIIcon type="sound" class="h-14 w-14 text-primary-600" />
      <audio
        v-radar="{ name: 'audio-preview', desc: 'Listen to the submitted sound' }"
        class="w-full"
        :src="sample.frames[0]"
        controls
        preload="metadata"
        @ended="emit('previewed')"
      />
    </div>
    <div
      v-else-if="sample.type === AssetType.Backdrop"
      class="flex flex-1 flex-col items-center justify-center bg-grey-200"
    >
      <img class="w-full" :src="sample.frames[0]" :alt="$t(sample.name)" />
      <UIButton
        v-radar="{ name: 'inspect-backdrop', desc: 'Inspect the full backdrop' }"
        class="my-3"
        type="secondary"
        size="small"
        @click="fullSize = true"
      >
        {{ $t({ zh: '查看大图', en: 'Inspect full image' }) }}
      </UIButton>
      <UIModalDialog class="relative" :visible="fullSize" size="large" @update:visible="fullSize = false">
        <img :src="sample.frames[0]" :alt="$t(sample.name)" class="w-full" @load="emit('previewed')" />
        <UIModalClose class="absolute top-3 right-3" @click="fullSize = false" />
      </UIModalDialog>
    </div>
    <template v-else>
      <div class="costume flex min-h-56 items-center justify-center overflow-hidden flex-1">
        <img
          :src="sample.frames[frame]"
          class="w-[62%] max-w-72 [image-rendering:pixelated]"
          :class="{ playing }"
          :alt="$t(sample.name)"
        />
      </div>
      <div class="flex h-14 items-center justify-between gap-2 px-4">
        <span class="text-grey-700">{{
          $t({
            zh: `${sample.frames.length} 个造型`,
            en: sample.frames.length === 1 ? '1 costume' : `${sample.frames.length} costumes`
          })
        }}</span>
        <UIButton
          v-radar="{ name: 'preview-button', desc: 'Preview the selected sprite before review' }"
          icon="play"
          type="secondary"
          size="small"
          :disabled="playing"
          @click="preview"
        >
          {{ playing ? $t({ zh: '预览中', en: 'Playing' }) : $t({ zh: '播放预览', en: 'Preview' }) }}
        </UIButton>
      </div>
    </template>
  </div>
</template>
<style scoped>
.costume {
  background: repeating-conic-gradient(var(--ui-color-grey-200) 0 25%, var(--ui-color-grey-100) 0 50%) 0 / 36px 36px;
}
@media (prefers-reduced-motion: no-preference) {
  .playing {
    animation: walk 1.5s ease-in-out;
  }
}
@keyframes walk {
  25% {
    transform: translateX(-24%);
  }
  75% {
    transform: translateX(24%);
  }
}
</style>
