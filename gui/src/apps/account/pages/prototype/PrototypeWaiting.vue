<script setup lang="ts">
import { computed } from 'vue'
import { UIFullWidthButton, UIIcon } from '@/components/ui'
import type { PrototypeModel } from './use-prototype'

const props = defineProps<{ model: PrototypeModel }>()
const { state, provider, helperName, purposeText } = props.model
const status = computed(() => {
  if (state.lostCode)
    return {
      title: '需要重新发起验证',
      description: '页面重新加载后无法再次显示原校验码。如果已经输入校验码，可以先检查结果。',
      icon: 'warning' as const
    }
  if (state.attempt === 'succeeded')
    return { title: '验证已完成', description: '可以检查并核对本次验证结果。', icon: 'success' as const }
  if (state.attempt === 'expired')
    return { title: '本次验证已过期', description: '请重新发起验证，或改用其他验证方式。', icon: 'clock' as const }
  if (state.attempt === 'failed')
    return { title: '验证未完成', description: '请重试或改用其他验证方式。', icon: 'warning' as const }
  if (state.attempt === 'cancelled')
    return { title: '已取消验证', description: '可以重新发起验证，或改用其他方式。', icon: 'info' as const }
  if (state.attempt === 'processing')
    return { title: '正在处理验证结果', description: '请稍后检查验证结果。', icon: 'clock' as const }
  return {
    title: '等待完成验证',
    description: `请在${helperName.value}中完成 ${provider.value.label} 验证，然后回到此页面。`,
    icon: 'clock' as const
  }
})
</script>

<template>
  <div class="flex flex-col gap-5">
    <div class="flex min-h-8 items-center justify-between gap-2">
      <button
        v-radar="{ name: 'other-verification-button', label: '其他验证方式', desc: '' }"
        type="button"
        class="inline-flex min-h-9 cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-sm text-grey-800 hover:text-turquoise-700"
        @click="model.changeMethod"
      >
        <UIIcon type="arrowRightSmall" class="h-4 w-4 rotate-180" />其他验证方式
      </button>
    </div>
    <span class="flex h-14 w-14 items-center justify-center rounded-full bg-turquoise-100 text-turquoise-700"
      ><UIIcon :type="status.icon" class="h-7 w-7"
    /></span>
    <div>
      <h2 class="m-0 text-2xl font-semibold text-title">{{ status.title }}</h2>
      <p class="m-0 mt-2 text-sm/6 text-hint-1">{{ status.description }}</p>
    </div>
    <p
      v-if="state.notice !== ''"
      class="m-0 rounded-lg bg-turquoise-100 p-3 text-sm/6 text-turquoise-700"
      role="status"
    >
      {{ state.notice }}
    </p>
    <section class="rounded-lg border border-grey-400 bg-grey-200 p-4">
      <div class="flex items-center gap-3">
        <img :src="provider.logo" alt="" class="h-8 w-8" /><strong class="text-base font-medium text-title">{{
          provider.label
        }}</strong>
      </div>
      <p class="m-0 mt-3 text-sm/6 text-hint-1">{{ purposeText }}</p>
    </section>
    <p
      v-if="state.attempt === 'paired'"
      class="m-0 flex items-center gap-2 rounded-lg bg-turquoise-100 p-3 text-sm text-turquoise-700"
    >
      <UIIcon type="check" class="h-4 w-4 shrink-0" />已配对，等待完成验证
    </p>
    <div class="flex flex-col gap-3">
      <UIFullWidthButton
        v-if="state.attempt !== 'expired'"
        primary
        class="h-auto! min-h-12 px-3! py-3!"
        @click="model.checkResult"
        ><span class="text-base">检查结果</span></UIFullWidthButton
      ><UIFullWidthButton
        class="h-auto! min-h-12 px-3! py-3!"
        :primary="state.attempt === 'expired'"
        :disabled="state.providerDisabled"
        @click="model.retry"
        ><span class="text-base">重新发起验证</span></UIFullWidthButton
      >
    </div>
    <p class="m-0 text-xs/5 text-hint-1">重新发起后，原链接和校验码将失效。</p>
    <div class="border-t border-grey-400 pt-3">
      <button
        v-radar="{ name: 'cancel-verification-flow', label: model.cancelText.value, desc: '' }"
        type="button"
        class="min-h-10 w-full cursor-pointer rounded-md border-0 bg-transparent px-3 text-sm text-grey-800 hover:bg-grey-300"
        @click="model.cancel"
      >
        {{ model.cancelText.value }}
      </button>
    </div>
  </div>
</template>
