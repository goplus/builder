<script setup lang="ts">
import { UIButton, UICard, UIIcon } from '@/components/ui'
import productLogo from '@/assets/logo.svg'

import { productNames, type DemoAccount, type ProductId } from './model'

const props = defineProps<{ allowed: boolean; product: ProductId; account: DemoAccount }>()
defineEmits<{ restart: []; login: []; product: [value: ProductId] }>()
</script>

<template>
  <main class="min-h-screen bg-grey-200">
    <aside
      class="flex flex-wrap items-center justify-between gap-3 border-b border-grey-400 bg-grey-300 px-6 py-3"
      aria-label="Demo 说明"
    >
      <div>
        <div class="font-medium text-title">Demo · {{ productNames[product] }} 产品页面</div>
        <p class="m-0 mt-1 text-sm text-hint-1">
          {{ allowed ? '已完成模拟登录并返回产品。' : '已拒绝本次授权，产品保持未登录。' }}以下区域仅展示产品状态。
        </p>
      </div>
      <div class="flex flex-wrap gap-2">
        <UIButton
          type="white"
          size="small"
          @click="$emit('product', props.product === 'xbuilder' ? 'xatom' : 'xbuilder')"
          >体验 {{ product === 'xbuilder' ? 'XAtom' : 'XBuilder' }} 登录</UIButton
        >
        <UIButton type="white" size="small" @click="$emit('login')">再次发起登录</UIButton>
        <UIButton type="neutral" size="small" @click="$emit('restart')">重置演示</UIButton>
      </div>
    </aside>
    <header class="border-b border-grey-400 bg-grey-100">
      <div class="mx-auto flex min-h-16 max-w-250 flex-wrap items-center justify-between gap-3 px-6 py-3">
        <div class="flex items-center gap-2">
          <img :src="productLogo" alt="" class="h-8 w-8" /><strong class="text-xl text-title">{{
            productNames[product]
          }}</strong>
        </div>
        <div v-if="allowed" class="flex flex-wrap items-center gap-3 text-text">
          <span class="flex h-8 w-8 items-center justify-center rounded-full bg-turquoise-200 text-turquoise-600">{{
            account.initial
          }}</span>
          <span>{{ account.name }}</span>
        </div>
        <UIButton v-else @click="$emit('login')">登录</UIButton>
      </div>
    </header>
    <section class="mx-auto max-w-250 px-6 py-8">
      <h1 class="m-0 text-2xl text-title">{{ allowed ? '你的项目' : '发现项目' }}</h1>
      <UICard class="mt-6 flex min-h-64 flex-col items-center justify-center gap-3 p-8 text-center">
        <UIIcon type="folder" class="h-10 w-10 text-grey-700" />
        <p class="m-0 text-text">{{ productNames[product] }} 产品内容示意区域</p>
        <p class="m-0 max-w-120 text-sm text-hint-1">
          {{
            allowed
              ? '当前产品使用的 XBuilder 账号：' + account.name + '（@' + account.username + '）。'
              : '本次没有建立产品登录状态。'
          }}
        </p>
      </UICard>
    </section>
  </main>
</template>
