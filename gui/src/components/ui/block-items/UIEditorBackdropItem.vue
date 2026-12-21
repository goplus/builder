<template>
  <UIBlockItem :active="selectable && selectable.selected" :loading="loading" :interactive="!!selectable">
    <div class="mt-0.5 flex min-h-0 w-full flex-col items-center">
      <UIImg class="h-11 w-16 rounded-[4px]" size="cover" :src="imgSrc" :loading="imgLoading" />
    </div>
    <UIBlockItemTitle :title="name">
      {{ name }}
    </UIBlockItemTitle>
    <slot></slot>
  </UIBlockItem>
</template>
<script setup lang="ts">
import UIBlockItem from './UIBlockItem.vue'
import UIImg from '../UIImg.vue'
import UIBlockItemTitle from './UIBlockItemTitle.vue'

withDefaults(
  defineProps<{
    imgSrc: string | null
    imgLoading: boolean
    name: string
    selectable?: false | { selected: boolean }
    loading?: boolean
  }>(),
  {
    selectable: false,
    loading: false
  }
)
</script>
