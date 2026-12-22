<script setup lang="ts">
import { ref } from 'vue'

defineProps<{ src?: string | null }>()
const failed = ref<string | null>(null)
</script>

<template>
  <span
    class="flex flex-none items-center justify-center overflow-hidden rounded-full bg-grey-100"
    :class="{ 'inset-ring inset-ring-grey-400': !src || src === failed }"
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
    <span v-else class="default-avatar size-3/5 bg-turquoise-600" />
  </span>
</template>

<style scoped>
.default-avatar {
  mask: url('./password-section/user.svg') center / contain no-repeat;
}
</style>
