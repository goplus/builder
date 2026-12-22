<script lang="ts">
export type AccountMethodsMode = 'methods' | 'add' | 'remove'
</script>

<script setup lang="ts">
import { computed } from 'vue'

import { UIButton, UIConfirmDialog, UIDivider, UIFullWidthButton } from '@/components/ui'
import pcIllustrationUrl from '@/components/account/sign-in/illustration.svg'
import wechatLogo from '@/components/account/sign-in/provider-button/wechat-monochrome.svg'
import qqLogo from '@/components/account/sign-in/provider-button/qq-colorful.svg'
import githubLogo from '@/components/account/sign-in/provider-button/github-colorful.svg'
import googleLogo from '@/components/account/sign-in/provider-button/google-colorful.svg'
import appleLogo from '@/components/account/sign-in/provider-button/apple-colorful.svg'
import xLogo from '@/components/account/sign-in/provider-button/x-colorful.svg'

import type { ProviderName } from './PrototypeMethods.vue'
import PrototypeIdentity, { type IdentityTone } from './PrototypeIdentity.vue'

type ProviderDetails = {
  name: ProviderName
  label: string
  logo: string
  initial: string
  tone: IdentityTone
}

type LoginMethod = ProviderDetails & {
  identity: string
  boundAt: string
}

const props = withDefaults(
  defineProps<{
    mode: AccountMethodsMode
    accountUsername: string
    backText: string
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
  signOut: []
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
    tone: 'yellow'
  },
  qq: {
    name: 'qq',
    label: 'QQ',
    logo: qqLogo,
    initial: 'Q',
    tone: 'green'
  },
  github: {
    name: 'github',
    label: 'GitHub',
    logo: githubLogo,
    initial: 'J',
    tone: 'blue'
  },
  google: {
    name: 'google',
    label: 'Google',
    logo: googleLogo,
    initial: 'G',
    tone: 'red'
  },
  apple: {
    name: 'apple',
    label: 'Apple',
    logo: appleLogo,
    initial: 'A',
    tone: 'grey'
  },
  x: {
    name: 'x',
    label: 'X',
    logo: xLogo,
    initial: 'X',
    tone: 'grey'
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
</script>

<template>
  <section
    class="account-methods-shell relative flex w-full max-w-250 flex-col items-stretch justify-center rounded-[16px] bg-white/80 py-16 tablet:h-150 tablet:flex-row tablet:py-18"
    :class="mode !== 'add' ? 'max-h-[calc(100dvh-32px)]' : null"
    style="box-shadow: 0 16px 32px -12px rgba(64, 186, 196, 0.18)"
  >
    <h1 class="absolute left-6 top-6 m-0 text-[26px]/9 text-title tablet:left-15 tablet:top-8">XBuilder 账号</h1>

    <div
      class="illustration hidden flex-1 border-r border-[#e0e7ef] bg-center bg-[length:472px] bg-no-repeat tablet:block"
      :style="{ backgroundImage: 'url(' + pcIllustrationUrl + ')' }"
      aria-hidden="true"
    ></div>

    <div class="flex min-h-0 min-w-0 flex-1 flex-col items-center justify-center">
      <div
        class="account-methods-content min-h-0 max-h-full w-full max-w-125 px-6 tablet:px-[85px]"
        :class="mode === 'add' ? 'overflow-y-auto' : 'flex flex-col'"
      >
        <template v-if="mode === 'methods' || mode === 'remove'">
          <a
            href="#"
            class="mb-3 inline-flex shrink-0 items-center gap-1 self-start text-lg/6 text-grey-800 no-underline transition-colors duration-200 hover:text-[#0aa5be]"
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
            {{ backText }}
          </a>
          <PrototypeIdentity class="mb-3 shrink-0" name="Jia Lin" :username="accountUsername" initial="J" tone="yellow">
            <template #action>
              <UIButton
                v-radar="{ name: 'sign-out-button', desc: 'Sign out from the current account' }"
                type="white"
                size="small"
                class="shrink-0"
                @click="emit('signOut')"
              >
                退出登录
              </UIButton>
            </template>
          </PrototypeIdentity>

          <h2 class="m-0 shrink-0 text-xl font-semibold text-title">已有登录方式</h2>
          <div class="login-methods-list mt-3 flex min-h-0 flex-col gap-1 overflow-y-auto border-t border-grey-300">
            <div
              v-for="method in visibleMethods"
              :key="method.name"
              v-radar="{
                name: 'login-method-item',
                desc: 'A linked third-party login method',
                attrs: { name: method.name }
              }"
              class="shrink-0 border-b border-grey-300"
            >
              <PrototypeIdentity
                :platform="method.label"
                :name="method.identity"
                :initial="method.initial"
                :tone="method.tone"
                :detail="'绑定于 ' + method.boundAt"
                status="可用"
              >
                <template #action>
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
                </template>
              </PrototypeIdentity>
            </div>
          </div>

          <UIFullWidthButton
            v-radar="{ name: 'add-login-method-button', desc: 'Choose another third-party login method' }"
            primary
            class="mt-4 shrink-0"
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
            {{ backText }}
          </a>
          <h2 class="m-0 text-xl font-semibold text-title">添加登录方式</h2>
          <PrototypeIdentity
            class="mt-4"
            heading="当前账号"
            name="Jia Lin"
            :username="accountUsername"
            initial="J"
            tone="yellow"
          />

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

        <UIConfirmDialog
          v-if="mode === 'remove'"
          :visible="true"
          title="移除登录方式"
          :content="`移除后，无法使用${methodToRemove.label}（${methodToRemove.identity}）登录账号。当前已登录的会话不会受到影响。`"
          cancel-text="取消"
          confirm-text="移除登录方式"
          @cancelled="emit('back')"
          @resolved="emit('confirmRemove')"
        >
          <PrototypeIdentity
            class="mt-2"
            :platform="methodToRemove.label"
            :name="methodToRemove.identity"
            :initial="methodToRemove.initial"
            :tone="methodToRemove.tone"
          />
        </UIConfirmDialog>
      </div>
    </div>
  </section>
</template>
