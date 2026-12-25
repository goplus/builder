<script setup lang="ts">
import logoUrl from '@/components/account/sign-in/logo.svg'
import pcIllustrationUrl from '@/components/account/sign-in/illustration.svg'

withDefaults(defineProps<{ product: boolean; centerContent?: boolean }>(), { centerContent: false })
</script>

<template>
  <section
    class="relative flex w-full flex-col overflow-hidden rounded-[16px] bg-white/95"
    :class="
      product
        ? 'account-layout h-150 max-h-[calc(100dvh-32px)] max-w-250 py-16 tablet:flex-row tablet:bg-white/80 tablet:py-18'
        : 'account-window h-180 max-h-[calc(100dvh-32px)] max-w-160'
    "
    style="box-shadow: 0 16px 32px -12px rgba(64, 186, 196, 0.18)"
  >
    <h1 v-if="product" class="absolute left-6 top-6 m-0 text-[26px]/9 text-title tablet:left-15 tablet:top-8">登录</h1>
    <header v-else class="flex shrink-0 items-center gap-3 border-b border-grey-300 px-6 py-5 tablet:px-8">
      <img :src="logoUrl" alt="" class="h-8 w-8" />
      <h1 class="m-0 text-xl font-medium text-title">XBuilder 账号</h1>
    </header>
    <div
      v-if="product"
      class="illustration hidden flex-1 border-r border-[#e0e7ef] bg-center bg-[length:472px] bg-no-repeat tablet:block"
      :style="{ backgroundImage: 'url(' + pcIllustrationUrl + ')' }"
      aria-hidden="true"
    ></div>
    <div
      class="flex min-h-0 min-w-0 flex-1 flex-col items-center justify-center"
      :class="product ? null : 'px-6 py-6 tablet:px-12 tablet:py-8'"
    >
      <div
        class="account-form flex h-full min-h-0 w-full flex-col"
        :class="[product ? 'max-w-125 px-6 tablet:px-[85px]' : 'max-w-120', centerContent ? 'justify-center' : null]"
      >
        <slot></slot>
      </div>
    </div>
  </section>
</template>
