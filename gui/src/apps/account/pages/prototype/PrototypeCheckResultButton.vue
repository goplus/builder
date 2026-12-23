<script setup lang="ts">
defineEmits<{ click: [] }>()
</script>

<template>
  <button
    v-radar="{ name: 'check-verification-result', label: '检查验证结果', desc: '检查当前验证进度' }"
    type="button"
    class="inline-flex min-h-9 w-fit cursor-pointer items-center border-0 bg-transparent p-0 text-[12px] text-turquoise-700 hover:text-turquoise-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-turquoise-600"
    @click="$emit('click')"
  >
    检查验证结果
  </button>
</template>
