<script setup lang="ts">
defineProps<{ title?: string; compact?: boolean }>()
</script>

<template>
  <section class="flex flex-col text-left" :class="compact ? 'gap-2' : 'gap-3'">
    <h2 v-if="title || $slots.title" class="m-0 text-base font-semibold text-title">
      <slot name="title">{{ title }}</slot>
    </h2>
    <slot />
  </section>
</template>
