<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'

defineProps<{ text: string }>()
const label = ref<HTMLElement>()
const clipped = ref(false)
const expanded = ref(false)
let observer: ResizeObserver | null = null
onMounted(() => {
  observer = new ResizeObserver(() => {
    if (label.value && !expanded.value)
      clipped.value = (label.value.firstElementChild ?? label.value).scrollWidth > label.value.clientWidth
  })
  observer.observe(label.value!)
})
onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <span ref="label" class="block min-w-0" :class="{ truncate: !expanded }">
    <button
      v-if="clipped"
      type="button"
      class="block w-full cursor-pointer border-none bg-transparent p-0 text-left text-inherit [font:inherit] hover:underline"
      :class="expanded ? 'wrap-anywhere' : 'truncate'"
      :aria-expanded="expanded"
      :title="text"
      @click="expanded = !expanded"
    >
      {{ text }}
    </button>
    <template v-else>{{ text }}</template>
  </span>
</template>
