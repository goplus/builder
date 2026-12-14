<script setup lang="ts">
import { ref, watchEffect } from 'vue'

const props = defineProps<{
  /** The scrollable slot element, or null to keep its native scrollbar. */
  scrollport: HTMLElement | null
  label: string
}>()

const scrollTop = ref(0)
const maxScroll = ref(0)

watchEffect(
  (onCleanup) => {
    const el = props.scrollport
    if (el == null) return
    const syncPosition = () => (scrollTop.value = el.scrollTop)
    const measure = () => {
      maxScroll.value = el.scrollHeight - el.clientHeight
      syncPosition()
    }
    const resize = new ResizeObserver(measure)
    resize.observe(el)
    const items = new MutationObserver(measure)
    items.observe(el, { childList: true })
    el.addEventListener('scroll', syncPosition)
    measure()
    onCleanup(() => {
      resize.disconnect()
      items.disconnect()
      el.removeEventListener('scroll', syncPosition)
    })
  },
  { flush: 'post' }
)

function scrollFromSlider(event: Event) {
  if (props.scrollport != null) props.scrollport.scrollTop = (event.currentTarget as HTMLInputElement).valueAsNumber
}

function handleSliderWheel(event: WheelEvent) {
  const el = props.scrollport
  if (el == null || event.ctrlKey) return
  let distance = event.deltaY
  if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) distance *= parseFloat(getComputedStyle(el).fontSize)
  if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE) distance *= el.clientHeight
  const previous = el.scrollTop
  el.scrollTop += distance
  if (el.scrollTop !== previous) event.preventDefault()
}
</script>

<template>
  <div :class="scrollport == null ? 'contents' : 'panel-scroll-area relative min-h-0 flex flex-col'">
    <slot></slot>
    <input
      v-if="scrollport != null && maxScroll > 0"
      type="range"
      class="panel-scrollbar absolute right-0 m-0 w-2 appearance-none border-0 bg-transparent p-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-main"
      :aria-controls="scrollport.id"
      :aria-label="label"
      aria-orientation="vertical"
      min="0"
      :max="maxScroll"
      :value="scrollTop"
      @input="scrollFromSlider"
      @wheel="handleSliderWheel"
    />
  </div>
</template>

<style scoped>
.panel-scroll-area > :slotted(*) {
  scrollbar-width: none;
}

.panel-scroll-area > :slotted(*)::-webkit-scrollbar {
  display: none;
}

.panel-scrollbar {
  --thumb-height: 52px;
  /* A 72px-high stage list still needs room to drag the thumb. */
  --track-inset: clamp(0px, (100% - 72px) / 2, min(24px, 10%));
  writing-mode: vertical-lr;
  direction: ltr;
  top: var(--track-inset);
  height: calc(100% - 2 * var(--track-inset));
}

.panel-scrollbar::-webkit-slider-thumb {
  appearance: none;
  width: 8px;
  height: var(--thumb-height);
  background: var(--ui-color-grey-500);
  clip-path: inset(0 0 0 4px round 2px);
}

.panel-scrollbar::-moz-range-thumb {
  width: 8px;
  height: var(--thumb-height);
  border: 0;
  border-radius: 0;
  background: var(--ui-color-grey-500);
  clip-path: inset(0 0 0 4px round 2px);
}
</style>
