<script setup lang="ts">
import { UIButton, UICard, UIIcon } from '@/components/ui'
import productLogo from '@/assets/logo.svg'

withDefaults(defineProps<{ allowed: boolean; displayName: string; username: string; fromPassword?: boolean }>(), {
  fromPassword: false
})
defineEmits<{ restart: [] }>()
</script>

<template>
  <main class="min-h-screen bg-grey-200">
    <aside
      class="flex flex-wrap items-center justify-between gap-3 border-b border-grey-400 bg-grey-300 px-6 py-3"
      aria-label="Demo 说明"
    >
      <div>
        <div class="font-medium text-title">Demo · 产品落地示意</div>
        <p class="m-0 mt-1 text-sm text-hint-1">
          {{
            allowed
              ? fromPassword
                ? '已模拟账号密码登录并返回 XBuilder；此处仅展示产品登录后的状态。'
                : '已模拟授权并返回 XBuilder；此处仅展示产品登录后的状态。'
              : '已模拟拒绝授权并返回 XBuilder；产品保持未登录。'
          }}
          正式流程会直接返回产品，没有额外的账号成功页。
        </p>
      </div>
      <UIButton type="white" size="small" @click="$emit('restart')">重新演示</UIButton>
    </aside>
    <header class="border-b border-grey-400 bg-grey-100">
      <div class="mx-auto flex h-12 max-w-250 items-center justify-between px-6">
        <div class="flex items-center gap-2">
          <img :src="productLogo" alt="XBuilder" class="h-8 w-8" /><strong class="text-xl text-title">XBuilder</strong>
        </div>
        <div v-if="allowed" class="flex items-center gap-2 text-text">
          <span class="flex h-8 w-8 items-center justify-center rounded-full bg-turquoise-200 text-turquoise-600">{{
            displayName.charAt(0).toUpperCase()
          }}</span
          >{{ displayName }}
        </div>
        <UIButton v-else @click="$emit('restart')">登录</UIButton>
      </div>
    </header>
    <section class="mx-auto max-w-250 px-6 py-8">
      <h1 class="m-0 text-2xl text-title">{{ allowed ? '你的项目' : '发现项目' }}</h1>
      <UICard class="mt-6 flex min-h-64 flex-col items-center justify-center gap-3 p-8 text-center">
        <UIIcon type="folder" class="h-10 w-10 text-grey-700" />
        <p class="m-0 text-text">产品内容示意区域</p>
        <p class="m-0 max-w-120 text-sm text-hint-1">
          {{ allowed ? '模拟登录账号：' + displayName + '（@' + username + '）。' : '本次没有建立产品登录状态。' }}
          这里不读取项目或账号数据，也不建立真实登录会话。
        </p>
      </UICard>
    </section>
  </main>
</template>
