<script setup lang="ts">
withDefaults(
  defineProps<{
    primary?: boolean
    disabled?: boolean
    imgSrc?: string | null
    htmlType?: 'button' | 'submit' | 'reset'
  }>(),
  { primary: false, disabled: false, imgSrc: null, htmlType: 'button' }
)

defineEmits<{ click: [] }>()
</script>

<template>
  <button
    :type="htmlType"
    :disabled="disabled"
    class="prototype-button flex min-h-[50px] w-full cursor-pointer items-center justify-center gap-3 rounded-lg border px-3 py-3 text-base/6 font-normal transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-turquoise-600 disabled:cursor-not-allowed disabled:border-transparent disabled:bg-(--ui-color-disabled-bg) disabled:text-(--ui-color-disabled-text)"
    :class="
      primary
        ? 'border-[#0bc0cf] bg-[#0bc0cf] text-white enabled:hover:border-[#0aa5be] enabled:hover:bg-[#0aa5be] enabled:active:border-[#0aa5be] enabled:active:bg-[#0aa5be]'
        : 'border-grey-500 bg-white text-grey-1000 enabled:hover:bg-grey-400 enabled:active:bg-grey-400'
    "
    @click="$emit('click')"
  >
    <img v-if="imgSrc != null" :src="imgSrc" alt="" class="h-6 w-6 shrink-0" />
    <span class="flex min-w-0 items-center justify-center gap-2"><slot></slot></span>
  </button>
</template>
