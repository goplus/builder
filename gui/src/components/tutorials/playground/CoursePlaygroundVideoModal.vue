<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, useId, watch } from 'vue'

import { Cancelled } from '@/utils/exception'
import { getFileMediaUrl } from '@/utils/media'
import type { Video } from '@/models/tutorial/video'
import { UIButton, UIError, UIIcon, UILoading, UIModal, UITooltip } from '@/components/ui'

const props = defineProps<{
  visible: boolean
  video: Video
  buttonText: string | null
}>()

const emit = defineEmits<{
  cancelled: []
  resolved: []
}>()

const videoAspectRatio = computed(() => props.video.aspectRatio ?? 16 / 9)

const videoElement = ref<HTMLVideoElement | null>(null)
const src = ref<string | null>(null)
const failed = ref(false)
const loading = ref(true)
const needsPlay = ref(true)
const muted = ref(false)
const controller = new AbortController()
const contentRef = ref<HTMLElement | null>(null)
const continueButtonRef = ref<InstanceType<typeof UIButton> | null>(null)
const soundButtonRef = ref<HTMLButtonElement | null>(null)
const contentSize = ref<{ width: number; height: number } | null>(null)
const continueButtonWidth = ref<number | null>(null)
const soundButtonWidth = ref<number | null>(null)
const viewportHeight = ref(window.innerHeight)
const soundTooltipId = useId()
const soundTooltipHovered = ref(false)
const soundTooltipFocused = ref(false)
const soundTooltipDismissed = ref(false)
const keyboardNavigation = ref(false)
const showSoundTooltip = computed(
  () => (soundTooltipHovered.value || soundTooltipFocused.value) && !soundTooltipDismissed.value
)
const separateSoundRow = computed(() => {
  if (contentSize.value == null || continueButtonWidth.value == null || soundButtonWidth.value == null) return false
  // The content box excludes p-6, matching the sound button's right-6 inset.
  // Keep a 12px gap beside the centered action, using the buttons' border-box widths.
  const sideSpace = (contentSize.value.width - continueButtonWidth.value) / 2
  // Add p-6 above/below the content and the modal mask's p-4 above/below the dialog.
  const dialogFits = contentSize.value.height + 2 * (24 + 16) <= viewportHeight.value
  return sideSpace < soundButtonWidth.value + 12 || !dialogFits
})

watch(
  [contentRef, () => continueButtonRef.value?.$el ?? null, soundButtonRef],
  ([content, continueButton, soundButton], _, onCleanup) => {
    contentSize.value = null
    continueButtonWidth.value = null
    soundButtonWidth.value = null
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.target === content) contentSize.value = entry.contentRect
        else if (entry.target === continueButton) continueButtonWidth.value = entry.borderBoxSize[0].inlineSize
        else if (entry.target === soundButton) soundButtonWidth.value = entry.borderBoxSize[0].inlineSize
      }
    })
    for (const element of [content, continueButton, soundButton]) {
      if (element != null) observer.observe(element, { box: 'border-box' })
    }
    onCleanup(() => observer.disconnect())
  },
  { flush: 'post' }
)

function onSoundFocus() {
  soundTooltipFocused.value = keyboardNavigation.value
  soundTooltipDismissed.value = false
}

function onSoundMouseenter() {
  soundTooltipHovered.value = true
  soundTooltipDismissed.value = false
}

function onKeydown(event: KeyboardEvent) {
  // Modal autofocus alone must not open the tooltip; require explicit keyboard input.
  if (event.key === 'Tab') keyboardNavigation.value = true
  if (event.target === soundButtonRef.value && (event.key === 'Enter' || event.key === ' ')) {
    soundTooltipFocused.value = true
    soundTooltipDismissed.value = false
  }
}

function onPointerdown() {
  keyboardNavigation.value = false
  soundTooltipFocused.value = false
}

function onViewportResize() {
  viewportHeight.value = window.innerHeight
}

function dismiss() {
  videoElement.value?.pause()
  controller.abort(new Cancelled('Video dismissed'))
  emit('resolved')
}

async function play() {
  const video = videoElement.value
  if (video == null) return
  if (video.ended) video.currentTime = 0
  needsPlay.value = false
  loading.value = true
  try {
    await video.play()
  } catch {
    needsPlay.value = true
    loading.value = false
  }
  if (controller.signal.aborted) video.pause()
}

async function load() {
  failed.value = false
  loading.value = true
  src.value = null
  try {
    src.value = await getFileMediaUrl(props.video.file, controller.signal)
  } catch {
    if (!controller.signal.aborted) failed.value = true
  }
}

function onPlaying() {
  const video = videoElement.value
  if (video == null) return
  if (typeof video.requestVideoFrameCallback !== 'function') {
    loading.value = false
    return
  }
  // The playing event can precede the first frame reaching the compositor.
  video.requestVideoFrameCallback(() => {
    if (video === videoElement.value && !controller.signal.aborted) loading.value = false
  })
}

onMounted(() => {
  void load()
  window.addEventListener('resize', onViewportResize)
  window.addEventListener('keydown', onKeydown, true)
  window.addEventListener('pointerdown', onPointerdown, true)
})
onBeforeUnmount(() => {
  window.removeEventListener('resize', onViewportResize)
  window.removeEventListener('keydown', onKeydown, true)
  window.removeEventListener('pointerdown', onPointerdown, true)
  videoElement.value?.pause()
  controller.abort(new Cancelled('Video unmounted'))
})
</script>

<template>
  <UIModal
    :visible="visible"
    size="large"
    :style="{ width: 'fit-content', maxWidth: 'min(960px, 100%)' }"
    :mask-closable="false"
    :close-on-esc="false"
    :radar="{ name: 'course-video', desc: 'Course-local instructional video' }"
  >
    <div
      ref="contentRef"
      class="course-video-content relative flex flex-col items-center gap-5 p-6"
      :class="{ 'separate-sound-row': separateSoundRow }"
    >
      <UITooltip
        v-if="src != null && !failed"
        :visible="showSoundTooltip"
        :delay="0"
        placement="bottom"
        @update:visible="soundTooltipHovered = $event"
      >
        <template #trigger>
          <button
            ref="soundButtonRef"
            v-radar="{
              name: 'course-video-sound',
              label: $t(muted ? { en: 'Turn sound on', zh: '打开声音' } : { en: 'Turn sound off', zh: '关闭声音' }),
              desc: 'Turn the Course video sound on or off'
            }"
            type="button"
            class="absolute right-6 bottom-6 flex size-10 cursor-pointer appearance-none items-center justify-center rounded-md border-0 bg-transparent p-0 text-grey-800 transition-colors hover:bg-grey-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600"
            :aria-pressed="!muted"
            v-bind="showSoundTooltip ? { 'aria-describedby': soundTooltipId } : {}"
            @mouseenter="onSoundMouseenter"
            @focus="onSoundFocus"
            @blur="soundTooltipFocused = false"
            @keydown.esc.stop.prevent="soundTooltipDismissed = true"
            @click="muted = !muted"
          >
            <UIIcon :type="muted ? 'volumeOff' : 'volumeUp'" class="size-5" />
          </button>
        </template>
        <span :id="soundTooltipId" role="tooltip" @mouseenter="soundTooltipHovered = true">
          {{ $t(muted ? { en: 'Sound is off', zh: '声音已关闭' } : { en: 'Sound is on', zh: '声音已开启' }) }}
        </span>
      </UITooltip>
      <div
        class="relative flex max-w-full items-center justify-center overflow-hidden rounded-md bg-grey-300"
        :style="{ aspectRatio: videoAspectRatio, width: `calc(65vh * ${videoAspectRatio})` }"
      >
        <UIError v-if="failed" class="p-6" :retry="load">
          {{ $t({ en: 'Failed to play the Course video', zh: '课程视频播放失败' }) }}
        </UIError>
        <UILoading
          v-else-if="loading"
          class="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-6"
        />
        <video
          v-if="src != null && !failed"
          ref="videoElement"
          class="block h-full w-full object-contain"
          crossorigin="anonymous"
          :src="src"
          :muted="muted"
          playsinline
          @loadeddata="play"
          @playing="onPlaying"
          @pause="needsPlay = true"
          @ended="needsPlay = true"
          @error="failed = true"
        ></video>
        <button
          v-if="src != null && needsPlay && !failed && !loading"
          v-radar="{
            name: 'course-video-play',
            label: $t({ en: 'Play video', zh: '播放视频' }),
            desc: 'Play or replay the Course video'
          }"
          type="button"
          class="absolute left-1/2 top-1/2 flex size-14 -translate-x-1/2 -translate-y-1/2 appearance-none items-center justify-center rounded-full border-0 bg-[rgba(36,41,47,0.25)] p-3.5 text-white outline-none transition-colors hover:bg-[rgba(36,41,47,0.5)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          @click="play"
        >
          <UIIcon type="play" class="size-7" />
        </button>
      </div>
      <UIButton
        ref="continueButtonRef"
        v-radar="{ name: 'course-continue', desc: 'Close the video and continue the Course' }"
        size="large"
        @click="dismiss"
      >
        {{ buttonText ?? $t({ en: 'Continue', zh: '继续' }) }}
      </UIButton>
    </div>
  </UIModal>
</template>

<style scoped>
/* Leave room for a second row and its tooltip without covering the video or primary action. */
.course-video-content.separate-sound-row {
  padding-bottom: 116px;
}
</style>
