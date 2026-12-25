<script setup lang="ts">
defineProps<{ title: string }>()
</script>

<template>
  <section class="flex flex-col gap-3 text-left">
    <h2 class="m-0 text-base font-semibold text-title">{{ title }}</h2>
    <slot />
  </section>
</template>
