<script setup lang="ts">
withDefaults(defineProps<{ status?: 'success' | 'expired' }>(), { status: 'success' })
</script>

<template>
  <svg
    class="h-6 w-6 shrink-0"
    :class="status === 'expired' ? 'text-yellow-500' : 'text-[#0bc0cf]'"
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
  >
    <circle cx="12" cy="12" r="12" fill="currentColor" />
    <path
      :d="status === 'expired' ? 'M12 6.5V12L15.5 15.5' : 'M6.5 12L10 15.5L17.5 8'"
      stroke="white"
      stroke-width="1.7"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  </svg>
</template>
