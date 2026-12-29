<script setup lang="ts">
defineProps<{ title: string; description?: string }>()
</script>

<template>
  <div class="relative text-center">
    <h1 class="m-0 text-2xl wrap-anywhere" :class="{ 'px-10': $slots.default }">{{ title }}</h1>
    <p v-if="description" class="mt-3 mb-0 text-balance wrap-anywhere text-text">{{ description }}</p>
    <slot />
  </div>
</template>
