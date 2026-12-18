<script setup lang="ts">
import { computed } from 'vue'
import { RouterView } from 'vue-router'
import { getUIConfig } from '@/setup/i18n'
import { useI18n } from '@/utils/i18n'
import { UIConfigProvider, UIMessageProvider } from '@/components/ui'
import background from '@/components/account/sign-in/bg.svg'
import mobileBackground from '@/components/account/sign-in/bg-mobile.svg'
import illustration from '@/components/account/sign-in/illustration.svg'
import mobileIllustration from '@/components/account/sign-in/illustration-mobile.svg'
import logo from '@/components/account/sign-in/logo.svg'

const i18n = useI18n()
const config = computed(() => getUIConfig(i18n))
const { lang } = i18n
</script>

<template>
  <UIConfigProvider :config="config">
    <UIMessageProvider>
      <main
        class="relative flex min-h-screen flex-col items-center justify-center bg-[#eff3fd] px-5 py-6 text-text tablet:px-8"
      >
        <img :src="background" alt="" class="absolute inset-0 hidden size-full object-cover tablet:block" />
        <img :src="mobileBackground" alt="" class="absolute inset-0 size-full object-cover tablet:hidden" />
        <img :src="mobileIllustration" alt="" class="absolute top-0 w-full max-w-115 tablet:hidden" />
        <section
          class="relative flex w-full max-w-105 flex-col gap-8 tablet:min-h-150 tablet:max-w-250 tablet:rounded-[16px] tablet:bg-white/85 tablet:px-8 tablet:py-8 tablet:shadow-[0_16px_32px_-12px_rgba(64,186,196,0.18)]"
        >
          <header class="flex items-center justify-between gap-3">
            <div class="flex items-center gap-3 text-lg font-semibold text-title tablet:text-xl">
              <img :src="logo" alt="" class="size-10" />
              {{ $t({ en: 'XBuilder Account', zh: 'XBuilder 账号' }) }}
            </div>
            <button
              class="cursor-pointer rounded-md border border-grey-400 bg-white px-3 py-1 text-sm text-grey-900 hover:border-primary-500"
              type="button"
              :lang="lang === 'zh' ? 'en' : 'zh'"
              @click="i18n.setLang(lang === 'zh' ? 'en' : 'zh')"
            >
              {{ lang === 'zh' ? 'English' : '简体中文' }}
            </button>
          </header>
          <div class="flex flex-1 items-stretch tablet:pb-6">
            <div class="hidden min-w-0 flex-1 items-center border-r border-grey-400 tablet:flex">
              <img :src="illustration" alt="" class="w-full" />
            </div>
            <div class="flex w-full min-w-0 flex-col justify-center tablet:w-1/2 tablet:min-w-90 tablet:pl-8">
              <div class="mx-auto w-full max-w-95 [overflow-wrap:anywhere]">
                <RouterView />
              </div>
            </div>
          </div>
        </section>
      </main>
    </UIMessageProvider>
  </UIConfigProvider>
</template>
