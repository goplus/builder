<script setup lang="ts">
import { ref } from 'vue'
import fallback from './password-section/user.svg'

defineProps<{ src?: string | null; initial: string }>()
const failed = ref<string | null>(null)
</script>

<template>
  <span
    class="grid flex-none place-items-center overflow-hidden rounded-full bg-turquoise-200 text-xl text-turquoise-600"
    aria-hidden="true"
  >
    <img
      v-if="src && src !== failed"
      crossorigin="anonymous"
      :src="src"
      alt=""
      class="size-full object-cover"
      @error="failed = src"
    />
    <template v-else-if="initial">{{ initial.toUpperCase() }}</template>
    <img v-else :src="fallback" alt="" class="size-6" />
  </span>
</template>
