<script setup lang="ts">
defineProps<{ muted?: boolean }>()
</script>

<template>
  <span
    class="inline-block shrink-0 rounded-sm px-1.5 text-sm"
    :class="muted ? 'bg-grey-400 text-text' : 'bg-primary-100 text-primary-700'"
    ><slot
  /></span>
</template>
