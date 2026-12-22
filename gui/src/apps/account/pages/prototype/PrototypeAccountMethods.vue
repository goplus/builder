<script lang="ts">
export type AccountMethodsMode = 'methods' | 'add' | 'remove'
</script>

<script setup lang="ts">
import { computed } from 'vue'

import { UIButton, UIDivider, UIFullWidthButton } from '@/components/ui'
import pcIllustrationUrl from '@/components/account/sign-in/illustration.svg'
import wechatLogo from '@/components/account/sign-in/provider-button/wechat-colorful.svg'
import qqLogo from '@/components/account/sign-in/provider-button/qq-colorful.svg'
import githubLogo from '@/components/account/sign-in/provider-button/github-colorful.svg'
import googleLogo from '@/components/account/sign-in/provider-button/google-colorful.svg'
import appleLogo from '@/components/account/sign-in/provider-button/apple-colorful.svg'
import xLogo from '@/components/account/sign-in/provider-button/x-colorful.svg'

import type { ProviderName } from './PrototypeMethods.vue'

type ProviderDetails = {
  name: ProviderName
  label: string
  logo: string
  initial: string
  avatarClass: string
}

type LoginMethod = ProviderDetails & {
  identity: string
  boundAt: string
}

const props = withDefaults(
  defineProps<{
    mode: AccountMethodsMode
    removeProvider?: ProviderName
    removedProviders?: readonly ProviderName[]
  }>(),
  {
    removeProvider: 'github',
    removedProviders: () => []
  }
)

const emit = defineEmits<{
  back: []
  add: []
  select: [provider: ProviderName]
  remove: [provider: ProviderName]
  confirmRemove: []
}>()

const providerDetails: Record<ProviderName, ProviderDetails> = {
  wechat: {
    name: 'wechat',
    label: '微信',
    logo: wechatLogo,
    initial: '林',
    avatarClass: 'bg-yellow-100 text-yellow-700'
  },
  qq: {
    name: 'qq',
    label: 'QQ',
    logo: qqLogo,
    initial: 'Q',
    avatarClass: 'bg-green-100 text-green-700'
  },
  github: {
    name: 'github',
    label: 'GitHub',
    logo: githubLogo,
    initial: 'J',
    avatarClass: 'bg-blue-100 text-blue-700'
  },
  google: {
    name: 'google',
    label: 'Google',
    logo: googleLogo,
    initial: 'G',
    avatarClass: 'bg-red-100 text-red-600'
  },
  apple: {
    name: 'apple',
    label: 'Apple',
    logo: appleLogo,
    initial: 'A',
    avatarClass: 'bg-grey-300 text-grey-800'
  },
  x: {
    name: 'x',
    label: 'X',
    logo: xLogo,
    initial: 'X',
    avatarClass: 'bg-grey-300 text-grey-800'
  }
}

const allMethods: LoginMethod[] = [
  { ...providerDetails.wechat, identity: '林嘉', boundAt: '2026年1月18日 16:28:00' },
  { ...providerDetails.github, identity: 'jia-dev', boundAt: '2026年6月8日 12:07:00' },
  { ...providerDetails.qq, identity: 'Q', boundAt: '2026年8月21日 17:09:00' }
]

const primaryProviders = [providerDetails.wechat, providerDetails.qq]
const otherProviders = [providerDetails.github, providerDetails.google, providerDetails.apple, providerDetails.x]
const visibleMethods = computed(() => allMethods.filter((method) => !props.removedProviders.includes(method.name)))
const methodToRemove = computed(
  () => allMethods.find((method) => method.name === props.removeProvider) ?? allMethods[1]
)
const retainedMethods = computed(() =>
  visibleMethods.value.filter((method) => method.name !== methodToRemove.value.name)
)
</script>

<template>
  <section
    class="account-methods-shell relative flex w-full max-w-250 flex-col items-stretch justify-center rounded-[16px] bg-white/80 py-16 tablet:h-150 tablet:flex-row tablet:py-18"
    style="box-shadow: 0 16px 32px -12px rgba(64, 186, 196, 0.18)"
  >
    <h1 class="absolute left-6 top-6 m-0 text-[26px]/9 text-title tablet:left-15 tablet:top-8">登录</h1>

    <div
      class="illustration hidden flex-1 border-r border-[#e0e7ef] bg-center bg-[length:472px] bg-no-repeat tablet:block"
      :style="{ backgroundImage: 'url(' + pcIllustrationUrl + ')' }"
      aria-hidden="true"
    ></div>

    <div class="flex min-h-0 min-w-0 flex-1 flex-col items-center justify-center">
      <div class="account-methods-content max-h-full w-full max-w-125 overflow-y-auto px-6 tablet:px-[85px]">
        <template v-if="mode === 'methods'">
          <a
            href="#"
            class="mb-3 inline-flex items-center gap-1 text-lg/6 text-grey-800 no-underline transition-colors duration-200 hover:text-[#0aa5be]"
            @click.prevent="emit('back')"
          >
            <svg
              class="rotate-180"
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
              />
            </svg>
            返回
          </a>
          <div class="mb-5 flex items-center justify-between gap-3">
            <div class="flex min-w-0 items-center gap-3">
              <span
                class="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-yellow-100 text-lg font-medium text-yellow-700"
              >
                J
              </span>
              <div class="flex min-w-0 items-center gap-2 text-base text-title">
                <span class="truncate font-semibold">Jia Lin</span>
                <span class="truncate text-sm text-grey-800">@lin_jia</span>
              </div>
            </div>
            <UIButton
              v-radar="{ name: 'sign-out-button', desc: 'Sign out from the current account' }"
              type="white"
              size="small"
              class="shrink-0"
            >
              退出登录
            </UIButton>
          </div>

          <h2 class="m-0 text-xl font-semibold text-title">登录方式</h2>
          <div class="mt-3 border-t border-grey-300">
            <div
              v-for="method in visibleMethods"
              :key="method.name"
              v-radar="{
                name: 'login-method-item',
                desc: 'A linked third-party login method',
                attrs: { name: method.name }
              }"
              class="flex items-center gap-3 border-b border-grey-300 py-3"
            >
              <span
                class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-base font-medium"
                :class="method.avatarClass"
              >
                {{ method.initial }}
              </span>
              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-2 text-base text-title">
                  <span class="font-semibold">{{ method.label }}</span>
                  <span class="truncate text-sm text-grey-800">{{ method.identity }}</span>
                  <span class="text-sm font-medium text-green-600">可用</span>
                </div>
                <div class="truncate text-sm text-grey-700">绑定于 {{ method.boundAt }}</div>
              </div>
              <UIButton
                v-radar="{
                  name: 'remove-login-method-button',
                  desc: 'Open the confirmation to remove this login method'
                }"
                type="white"
                size="small"
                class="shrink-0"
                @click="emit('remove', method.name)"
              >
                移除
              </UIButton>
            </div>
          </div>

          <UIFullWidthButton
            v-radar="{ name: 'add-login-method-button', desc: 'Choose another third-party login method' }"
            primary
            class="mt-4"
            @click="emit('add')"
          >
            <span aria-hidden="true" class="text-2xl leading-none">＋</span>
            添加登录方式
          </UIFullWidthButton>
        </template>

        <template v-else-if="mode === 'add'">
          <a
            href="#"
            class="mb-3 inline-flex items-center gap-1 text-lg/6 text-grey-800 no-underline transition-colors duration-200 hover:text-[#0aa5be]"
            @click.prevent="emit('back')"
          >
            <svg
              class="rotate-180"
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
              />
            </svg>
            返回
          </a>
          <h2 class="m-0 text-xl font-semibold text-title">添加登录方式</h2>
          <p class="m-0 mt-4 text-sm text-grey-800">当前账号</p>
          <div class="mt-2 flex items-center gap-3">
            <span
              class="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-yellow-100 text-lg font-medium text-yellow-700"
            >
              J
            </span>
            <div class="flex min-w-0 items-center gap-2 text-base text-title">
              <span class="truncate font-semibold">Jia Lin</span>
              <span class="truncate text-sm text-grey-800">@lin_jia</span>
            </div>
          </div>

          <div class="mt-4 flex flex-col items-center gap-5">
            <UIFullWidthButton
              v-for="(provider, index) in primaryProviders"
              :key="provider.name"
              v-radar="{
                name: 'add-provider-button',
                desc: 'Start adding this third-party login method',
                attrs: { name: provider.name }
              }"
              :primary="index === 0"
              :img-src="provider.logo"
              @click="emit('select', provider.name)"
            >
              {{ provider.label }}
            </UIFullWidthButton>

            <div class="flex w-full items-center gap-3 text-sm text-hint-1">
              <UIDivider class="w-auto flex-1" />
              <span class="whitespace-nowrap">其他登录方式</span>
              <UIDivider class="w-auto flex-1" />
            </div>

            <div class="flex items-center gap-4">
              <UIButton
                v-for="provider in otherProviders"
                :key="provider.name"
                v-radar="{
                  name: 'add-provider-button',
                  desc: 'Start adding this third-party login method',
                  attrs: { name: provider.name }
                }"
                type="neutral"
                shape="circle"
                size="large"
                class="border-transparent! enabled:hover:bg-grey-400! enabled:active:bg-grey-500!"
                :title="'使用 ' + provider.label"
                @click="emit('select', provider.name)"
              >
                <template #icon><img :src="provider.logo" :alt="provider.label" class="h-6 w-6" /></template>
              </UIButton>
            </div>
          </div>
        </template>

        <template v-else>
          <a
            href="#"
            class="mb-3 inline-flex items-center gap-1 text-lg/6 text-grey-800 no-underline transition-colors duration-200 hover:text-[#0aa5be]"
            @click.prevent="emit('back')"
          >
            <svg
              class="rotate-180"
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
              />
            </svg>
            返回
          </a>
          <h2 class="m-0 text-xl font-semibold text-title">要移除此登录方式吗？</h2>
          <p class="m-0 mt-4 text-sm text-grey-800">当前账号</p>
          <div class="mt-2 flex items-center gap-3">
            <span
              class="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-yellow-100 text-lg font-medium text-yellow-700"
            >
              J
            </span>
            <div class="flex min-w-0 items-center gap-2 text-base text-title">
              <span class="truncate font-semibold">Jia Lin</span>
              <span class="truncate text-sm text-grey-800">@lin_jia</span>
            </div>
          </div>

          <section class="mt-4 rounded-lg bg-red-100 px-3 py-3">
            <h3 class="m-0 text-sm font-semibold text-title">将移除的登录方式</h3>
            <div class="mt-3 flex items-center gap-3">
              <span
                class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-base font-medium"
                :class="methodToRemove.avatarClass"
              >
                {{ methodToRemove.initial }}
              </span>
              <div class="min-w-0">
                <div class="flex items-center gap-2 text-base text-title">
                  <span class="font-semibold">{{ methodToRemove.label }}</span>
                  <span class="truncate text-sm text-grey-800">{{ methodToRemove.identity }}</span>
                  <span class="text-sm font-medium text-green-600">可用</span>
                </div>
                <div class="truncate text-sm text-grey-700">绑定于 {{ methodToRemove.boundAt }}</div>
              </div>
            </div>
          </section>

          <h3 class="m-0 mt-5 text-base font-semibold text-title">将保留的登录方式</h3>
          <div class="mt-2">
            <div v-for="method in retainedMethods" :key="method.name" class="flex items-center gap-3 py-2">
              <span
                class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-base font-medium"
                :class="method.avatarClass"
              >
                {{ method.initial }}
              </span>
              <div class="min-w-0">
                <div class="flex items-center gap-2 text-base text-title">
                  <span class="font-semibold">{{ method.label }}</span>
                  <span class="truncate text-sm text-grey-800">{{ method.identity }}</span>
                  <span class="text-sm font-medium text-green-600">可用</span>
                </div>
                <div class="truncate text-sm text-grey-700">绑定于 {{ method.boundAt }}</div>
              </div>
            </div>
          </div>

          <UIButton
            v-radar="{ name: 'confirm-remove-login-method-button', desc: 'Remove the selected login method' }"
            type="red"
            size="large"
            class="mt-3 w-full! rounded-lg!"
            @click="emit('confirmRemove')"
          >
            移除登录方式
          </UIButton>
        </template>
      </div>
    </div>
  </section>
</template>
