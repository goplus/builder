<script setup lang="ts">
withDefaults(defineProps<{ arrow?: boolean }>(), { arrow: false })
defineEmits<{ click: [] }>()
</script>

<template>
  <button
    type="button"
    class="inline-flex min-h-9 w-fit cursor-pointer items-center justify-center gap-1 border-0 bg-transparent p-0 text-sm text-grey-800 hover:text-turquoise-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-turquoise-600"
    @click="$emit('click')"
  >
    <slot></slot>
    <svg v-if="arrow" class="h-4 w-4" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M6.33325 4L10.3333 8L6.33325 12"
        stroke="currentColor"
        stroke-width="1.07"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  </button>
</template>
