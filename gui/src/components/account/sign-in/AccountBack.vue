<script setup lang="ts">
import AccountNavButton from './AccountNavButton.vue'

defineProps<{ label?: string }>()
</script>

<template>
  <AccountNavButton back>{{ label ?? $t({ zh: '返回', en: 'Back' }) }}</AccountNavButton>
</template>
