<script setup lang="ts">
import { computed } from 'vue'
import { providerIcons } from './sign-in/provider-button/provider'

const props = defineProps<{ name: string }>()
const icon = computed(() => providerIcons[props.name === '微信' ? 'wechat' : props.name.toLowerCase()]?.color)
</script>

<template>
  <span class="inline-flex items-center gap-1">
    <img v-if="icon" :src="icon" alt="" class="size-4 shrink-0" />
    {{ name }}
  </span>
</template>
