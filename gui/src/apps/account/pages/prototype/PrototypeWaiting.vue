<script setup lang="ts">
import PrototypeButton from './PrototypeButton.vue'
import PrototypeStatusIcon from './PrototypeStatusIcon.vue'
import PrototypeTextButton from './PrototypeTextButton.vue'
import PrototypeCheckResultButton from './PrototypeCheckResultButton.vue'
import { computed } from 'vue'
import { UIIcon } from '@/components/ui'
import type { PrototypeModel } from './use-prototype'

const props = defineProps<{ model: PrototypeModel }>()
const { state, provider, helperName, purposeText } = props.model
const status = computed(() => {
  if (state.lostCode)
    return {
      title: '需要重新发起验证',
      description: '页面重新加载后无法再次显示原校验码。如果已经输入校验码，可以先检查结果。'
    }
  if (state.attempt === 'succeeded') return { title: '验证已完成', description: '可以检查并核对本次验证结果。' }
  if (state.attempt === 'expired')
    return { title: '本次验证已过期', description: '请重新发起验证，或改用其他验证方式。' }
  if (state.attempt === 'failed') return { title: '验证未完成', description: '请重试或改用其他验证方式。' }
  if (state.attempt === 'cancelled') return { title: '已取消验证', description: '可以重新发起验证，或改用其他方式。' }
  if (state.attempt === 'processing') return { title: '正在处理验证结果', description: '请稍后检查验证结果。' }
  return {
    title: '等待完成验证',
    description: `请在${helperName.value}中完成 ${provider.value.label} 验证，然后回到此页面。`
  }
})
</script>

<template>
  <div class="flex flex-col gap-5">
    <div class="flex min-h-8 items-center justify-between gap-2">
      <button
        v-radar="{ name: 'other-verification-button', label: '其他验证方式', desc: '' }"
        type="button"
        class="inline-flex min-h-9 cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-lg/6 text-grey-800 hover:text-turquoise-700"
        @click="model.changeMethod"
      >
        <svg
          class="h-4 w-4 rotate-180"
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          <path
            d="M6.33325 4L10.3333 8L6.33325 12"
            stroke="currentColor"
            stroke-width="1.07"
            stroke-linecap="round"
            stroke-linejoin="round"
          /></svg
        >其他验证方式
      </button>
    </div>
    <div class="flex items-center gap-2">
      <PrototypeStatusIcon v-if="state.attempt === 'succeeded'" />
      <h2 class="m-0 text-2xl font-semibold text-title">{{ status.title }}</h2>
    </div>
    <p class="m-0 text-sm/6 text-hint-1">{{ status.description }}</p>
    <p
      v-if="state.notice !== ''"
      class="m-0 rounded-lg bg-turquoise-100 p-3 text-sm/6 text-turquoise-700"
      role="status"
    >
      {{ state.notice }}
    </p>
    <p
      v-if="state.attempt === 'paired'"
      class="m-0 flex items-center gap-2 rounded-lg bg-turquoise-100 p-3 text-sm text-turquoise-700"
    >
      <UIIcon type="check" class="h-4 w-4 shrink-0" />已配对，等待完成验证
    </p>
    <div class="flex flex-col items-start">
      <section class="w-full rounded-lg border border-grey-400 bg-grey-200 p-4">
        <div class="flex items-center gap-3">
          <img :src="provider.logo" alt="" class="h-8 w-8" /><strong class="text-base font-medium text-title">{{
            provider.label
          }}</strong>
        </div>
        <p class="m-0 mt-3 text-sm/6 text-hint-1">{{ purposeText }}</p>
      </section>
      <PrototypeCheckResultButton v-if="state.attempt !== 'expired'" @click="model.checkResult" />
    </div>
    <div class="flex flex-col gap-3">
      <PrototypeButton :primary="state.attempt === 'expired'" :disabled="state.providerDisabled" @click="model.retry"
        >重新发起验证</PrototypeButton
      >
      <PrototypeTextButton v-if="model.cancelText.value === '取消登录'" class="self-center" @click="model.cancel"
        >取消登录</PrototypeTextButton
      >
      <PrototypeButton v-else @click="model.cancel">{{ model.cancelText.value }}</PrototypeButton>
    </div>
  </div>
</template>
