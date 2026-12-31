<script setup lang="ts">
// This full-width button currently preserves the Account sign-in button style.
// Long term, we should decide whether it should become a UIButton variant or stay as a separate UI primitive.
withDefaults(
  defineProps<{
    primary?: boolean
    danger?: boolean
    disabled?: boolean
    imgSrc?: string | null
    htmlType?: 'button' | 'submit' | 'reset'
  }>(),
  {
    primary: false,
    disabled: false,
    imgSrc: null,
    htmlType: 'button'
  }
)

defineEmits<{
  click: []
}>()
</script>

<template>
  <button
    :type="htmlType"
    class="flex min-h-account-control w-full cursor-pointer items-center justify-center gap-3 rounded-lg border px-3 py-2 transition duration-200 disabled:cursor-wait disabled:opacity-70"
    :class="
      danger
        ? 'border-transparent bg-danger-500 text-grey-100 enabled:hover:bg-danger-400 enabled:active:bg-danger-600 disabled:cursor-not-allowed disabled:bg-grey-300 disabled:text-disabled-text'
        : primary
          ? 'border-transparent bg-primary-500 text-grey-100 enabled:hover:bg-primary-400 enabled:active:bg-primary-600'
          : 'border-grey-500 bg-grey-100 text-title enabled:hover:bg-grey-400 enabled:active:bg-grey-500'
    "
    :disabled="disabled"
    @click="$emit('click')"
  >
    <img v-if="imgSrc != null" class="w-6 h-6" :src="imgSrc" />
    <span class="text-xl">
      <slot></slot>
    </span>
  </button>
</template>
