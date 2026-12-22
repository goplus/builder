<script setup lang="ts">
import { UIButton, UIFullWidthButton, UIIcon } from '@/components/ui'
import { getProvider } from './data'

const provider = getProvider('github')
</script>

<template>
  <div class="flex flex-col gap-5">
    <div class="flex min-h-8 items-center justify-between gap-2">
      <button
        type="button"
        class="inline-flex min-h-9 items-center gap-1 border-0 bg-transparent p-0 text-sm text-grey-800"
      >
        <UIIcon type="arrowRightSmall" class="h-4 w-4 rotate-180" />其他验证方式</button
      ><UIButton type="white" shape="square" size="small" icon="more" />
    </div>
    <span class="flex h-14 w-14 items-center justify-center rounded-full bg-turquoise-100 text-turquoise-700"
      ><UIIcon type="clock" class="h-7 w-7"
    /></span>
    <div>
      <h2 class="m-0 text-2xl font-semibold text-title">等待完成验证</h2>
      <p class="m-0 mt-2 text-sm/6 text-hint-1">请在系统浏览器中完成 {{ provider.label }} 验证，然后回到此页面。</p>
    </div>
    <section class="rounded-lg border border-grey-400 bg-grey-200 p-4">
      <div class="flex items-center gap-3">
        <img :src="provider.logo" alt="" class="h-8 w-8" /><strong class="text-base font-medium text-title">{{
          provider.label
        }}</strong>
      </div>
      <p class="m-0 mt-3 text-sm/6 text-hint-1">用于验证已有的 XBuilder 账号，之后还需确认绑定。</p>
    </section>
    <p class="m-0 flex items-center gap-2 rounded-lg bg-turquoise-100 p-3 text-sm text-turquoise-700">
      <UIIcon type="check" class="h-4 w-4 shrink-0" />已配对，等待完成验证
    </p>
    <div class="flex flex-col gap-3">
      <UIFullWidthButton primary class="h-auto! min-h-12 px-3! py-3!"
        ><span class="text-base">检查结果</span></UIFullWidthButton
      ><UIFullWidthButton class="h-auto! min-h-12 px-3! py-3!"
        ><span class="text-base">重新发起验证</span></UIFullWidthButton
      >
    </div>
    <p class="m-0 text-xs/5 text-hint-1">重新发起后，原链接和校验码将失效。</p>
    <div class="border-t border-grey-400 pt-3">
      <button type="button" class="min-h-10 w-full rounded-md border-0 bg-transparent px-3 text-sm text-grey-800">
        取消登录
      </button>
    </div>
  </div>
</template>
