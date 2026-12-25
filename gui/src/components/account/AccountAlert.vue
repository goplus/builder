<script setup lang="ts">
import { UIIcon } from '@/components/ui'

defineProps<{ type: 'info' | 'error' | 'success' }>()
</script>

<template>
  <p
    :role="type === 'error' ? 'alert' : 'status'"
    class="flex items-start gap-2 rounded-md p-3 text-left text-sm [overflow-wrap:anywhere]"
    :class="{
      'bg-grey-300 text-grey-900': type === 'info',
      'bg-danger-100 text-danger-600': type === 'error',
      'bg-success-100 text-title': type === 'success'
    }"
  >
    <UIIcon :type="type" class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
    <span><slot /></span>
  </p>
</template>
