<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue'
import { AssetType } from '@/apis/asset'
import { UIButton, UIIcon, UIModalDialog, UIModalClose } from '@/components/ui'
import type { Sample } from './model'

const props = defineProps<{ sample: Sample }>()
const emit = defineEmits<{ previewed: [] }>()
const fullSize = ref(false)
const playing = ref(false)
const frame = ref(0)
const animated = computed(() => props.sample.frames.length > 1)
const backdrop = computed(() => props.sample.type === AssetType.Backdrop)
let timer: number
onUnmounted(() => window.clearInterval(timer))

function preview() {
  playing.value = true
  frame.value = 0
  let tick = 0
  timer = window.setInterval(() => {
    frame.value = ++tick % props.sample.frames.length
    if (tick === props.sample.frames.length * 2) {
      window.clearInterval(timer)
      playing.value = false
      emit('previewed')
    }
  }, 120)
}
</script>

<template>
  <div class="overflow-hidden rounded-lg border border-grey-400">
    <div
      v-if="sample.type === AssetType.Sound"
      class="flex h-48 flex-col items-center justify-center gap-6 bg-grey-200 px-5"
    >
      <UIIcon type="sound" class="size-14 text-primary-600" />
      <audio
        v-radar="{ name: 'audio-preview', label: $t(sample.name), desc: 'Listen to the sound' }"
        class="w-full"
        :src="sample.frames[0]"
        controls
        preload="metadata"
        @ended="emit('previewed')"
      />
    </div>
    <template v-else>
      <div class="flex h-48 items-center justify-center overflow-hidden" :class="backdrop ? 'bg-grey-200' : 'costume'">
        <img
          :src="sample.frames[frame]"
          :alt="$t(sample.name)"
          class="size-full object-contain [image-rendering:pixelated]"
          :class="{ 'p-5': !backdrop }"
        />
      </div>
      <div class="flex min-h-13 flex-wrap items-center justify-between gap-2 border-t border-grey-300 px-3 py-2">
        <div v-if="animated" class="flex min-w-0 flex-1 gap-1 overflow-x-auto">
          <button
            v-for="(src, i) in sample.frames"
            :key="i"
            v-radar="{
              name: 'costume',
              attrs: { index: String(i + 1) },
              label: $t({ zh: `造型 ${i + 1}`, en: `Costume ${i + 1}` }),
              desc: 'Inspect an individual costume'
            }"
            :aria-pressed="frame === i"
            :disabled="playing"
            type="button"
            class="size-8 shrink-0 rounded-sm border bg-white p-0.5 enabled:cursor-pointer enabled:hover:bg-primary-100"
            :class="frame === i ? 'border-primary-main' : 'border-grey-400'"
            @click="frame = i"
          >
            <img :src="src" alt="" class="size-full object-contain [image-rendering:pixelated]" />
          </button>
        </div>
        <span v-else class="text-sm text-grey-800">{{
          backdrop ? $t({ zh: '背景', en: 'Backdrop' }) : $t({ zh: '1 个造型', en: '1 costume' })
        }}</span>
        <UIButton
          v-if="animated"
          v-radar="{
            name: 'preview-button',
            label: $t({ zh: '播放预览', en: 'Play preview' }),
            desc: 'Play all sprite costumes'
          }"
          icon="play"
          type="secondary"
          size="small"
          :disabled="playing"
          @click="preview"
        >
          {{ playing ? $t({ zh: '播放中', en: 'Playing' }) : $t({ zh: '播放预览', en: 'Play preview' }) }}
        </UIButton>
        <UIButton
          v-else
          v-radar="{
            name: 'inspect-image',
            label: $t({ zh: '查看大图', en: 'Enlarge' }),
            desc: 'Inspect the full image'
          }"
          type="white"
          icon="enterFullScreen"
          size="small"
          @click="fullSize = true"
        >
          {{ $t({ zh: '查看大图', en: 'Enlarge' }) }}
        </UIButton>
      </div>
      <UIModalDialog
        class="relative"
        :visible="fullSize"
        :size="backdrop ? 'large' : 'small'"
        @update:visible="fullSize = false"
      >
        <div :class="{ 'costume p-10': !backdrop }">
          <img
            :src="sample.frames[0]"
            :alt="$t(sample.name)"
            class="block w-full [image-rendering:pixelated]"
            @load="emit('previewed')"
          />
        </div>
        <UIModalClose class="absolute top-3 right-3 bg-white" @click="fullSize = false" />
      </UIModalDialog>
    </template>
  </div>
</template>

<style scoped>
.costume {
  background: repeating-conic-gradient(var(--ui-color-grey-200) 0 25%, var(--ui-color-grey-100) 0 50%) 0 / 24px 24px;
}
</style>
