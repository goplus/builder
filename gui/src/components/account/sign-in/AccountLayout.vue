<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { UICard, UIIcon, UITooltip, useResponsive } from '@/components/ui'
import enIcon from '@/components/navbar/icons/en.svg'
import zhIcon from '@/components/navbar/icons/zh.svg'
import { useI18n } from '@/utils/i18n'
import { isMobile } from '@/utils/ua'

import AccountBack from './AccountBack.vue'
import mobileBg from './bg-mobile.svg'
import bg from './bg.svg'
import mobileArt from './illustration-mobile.svg'
import art from './illustration.svg'
import logo from './logo.svg'

const props = defineProps<{
  step: string
  back?: boolean
  backLabel?: string
  backDisabled?: boolean
  cancelLabel?: string | null
  management?: boolean
  mobilePreview?: boolean
}>()
defineEmits<{ back: []; cancel: [] }>()
const i18n = useI18n()
const { lang } = i18n
const narrow = useResponsive('mobile')
const framed = computed(() => props.mobilePreview && !isMobile() && !narrow.value)
const mobile = computed(() => props.mobilePreview || isMobile() || narrow.value)
const mobileBackground = `url("${mobileArt}"), url("${mobileBg}")`
const background = computed(() =>
  mobile.value
    ? {
        backgroundImage: mobileBackground,
        backgroundPosition: 'center top, center',
        backgroundSize: 'min(100%, 390px, 46dvh) auto, cover'
      }
    : { backgroundImage: 'url(' + bg + ')', backgroundPosition: 'center', backgroundSize: 'cover' }
)
const split = computed(() => !mobile.value && !props.management)
const entry = computed(() => props.step === 'login' || props.step === 'current')
const headingText = computed(() => i18n.t({ zh: '登录 XBuilder', en: 'Sign in to XBuilder' }))
const showLogo = computed(() => entry.value || props.step === 'other' || (split.value && props.step === 'password'))
const contentWidth = computed(() => {
  if (entry.value || props.step === 'other' || props.step === 'password') {
    // Keep the original sign-in width (295px / 330px) plus the section's horizontal padding.
    return mobile.value ? 'max-w-[335px]' : 'max-w-[378px]'
  }
  return props.step === 'manage' ? 'max-w-172' : 'max-w-112'
})
const navButton =
  'absolute top-4 flex size-8 cursor-pointer items-center justify-center rounded-full border-none bg-transparent p-0 text-grey-800 transition-colors duration-200 hover:bg-grey-400 active:bg-grey-500'
const screen = ref<HTMLElement | null>(null)
const content = ref<HTMLElement | null>(null)

watch(
  () => props.step,
  () => {
    const heading = content.value?.querySelector('h1')
    if (heading != null) {
      heading.tabIndex = -1
      heading.focus({ preventScroll: true })
    }
    if (framed.value) screen.value?.scrollTo(0, 0)
    else window.scrollTo(0, 0)
  },
  { flush: 'post' }
)
</script>

<template>
  <main
    :lang="lang"
    class="flex min-h-screen min-h-dvh flex-col text-base text-title [overflow-wrap:anywhere]"
    :class="framed ? 'items-center justify-center gap-3 bg-grey-300 py-3' : 'bg-[#eff3fd] bg-no-repeat'"
    :style="framed ? undefined : background"
  >
    <div
      ref="screen"
      :class="
        framed
          ? 'flex min-h-0 w-[390px] max-w-full flex-col overflow-y-auto rounded-lg bg-[#eff3fd] bg-no-repeat shadow-lg h-[min(844px,calc(100dvh-84px))]'
          : 'contents'
      "
      :style="framed ? background : undefined"
    >
      <header class="flex items-center justify-end px-4 py-2" :class="{ 'tablet:px-8 tablet:py-0': !framed }">
        <div v-if="management" class="mr-auto flex items-center gap-2.5 text-xl">
          <img :src="logo" class="size-8" alt="" />XBuilder {{ $t({ zh: '账号', en: 'Account' }) }}
        </div>
        <UITooltip placement="bottom">
          <template #trigger>
            <button
              type="button"
              class="flex h-12 cursor-pointer items-center border-none bg-transparent px-3 py-0 text-title transition-colors hover:text-primary-700"
              :aria-label="lang === 'en' ? '简体中文' : 'English'"
              @click="i18n.setLang(lang === 'en' ? 'zh' : 'en')"
            >
              <span
                aria-hidden="true"
                class="size-5 bg-current"
                :style="{ maskImage: `url(&quot;${lang === 'en' ? enIcon : zhIcon}&quot;)` }"
              />
            </button>
          </template>
          {{ $t({ zh: '中文 / English', en: 'English / 中文' }) }}
        </UITooltip>
      </header>
      <div
        class="flex flex-1 items-center justify-center px-3 py-3"
        :class="{ 'tablet:px-8': !framed, 'tablet:mb-12': !$slots.footer }"
      >
        <UICard
          class="relative w-full"
          :class="[
            mobile && !management
              ? 'max-w-96 bg-transparent shadow-none'
              : 'max-w-250 rounded-[16px] bg-white/80 shadow-[0_16px_32px_-12px_rgba(64,186,196,0.18)]',
            { 'min-h-150': !mobile, 'grid grid-cols-2': split, 'flex items-center': !split }
          ]"
        >
          <div v-if="split" class="my-18 flex items-center justify-center border-r border-[#e0e7ef]">
            <span v-if="showLogo" aria-hidden="true" class="absolute top-8 left-15 text-[26px]/9">
              {{ $t({ zh: '登录', en: 'Sign In' }) }}
            </span>
            <img :src="art" alt="" class="w-full max-w-118" />
          </div>
          <section
            ref="content"
            class="mx-auto flex w-full min-w-0 flex-col justify-center"
            :class="[
              mobile ? 'px-5 pb-7' : 'px-6 pb-8',
              mobile || entry ? 'gap-5' : 'gap-6',
              !showLogo && cancelLabel && mobile ? 'pt-14' : mobile ? 'pt-7' : 'pt-8',
              contentWidth
            ]"
          >
            <button
              v-if="cancelLabel"
              type="button"
              :class="navButton"
              class="right-4"
              :aria-label="cancelLabel"
              @click="$emit('cancel')"
            >
              <UIIcon type="close" class="size-6" />
            </button>
            <div v-if="entry" class="mb-11 flex flex-col items-center gap-3">
              <img :src="logo" alt="" class="size-18" />
              <h1
                class="m-0 text-center text-[24px]/7 font-semibold text-balance"
                :aria-label="split ? headingText : undefined"
              >
                <slot name="entryTitle">{{ split ? 'XBuilder' : headingText }}</slot>
              </h1>
            </div>
            <img
              v-else-if="showLogo"
              :src="logo"
              alt=""
              class="self-center -mb-2 tablet:-mb-3"
              :class="step === 'other' ? 'size-12' : 'size-18'"
            />
            <slot />
            <AccountBack
              v-if="back"
              :label="backLabel"
              class="-mt-2 tablet:-mt-3"
              :disabled="backDisabled"
              @click="$emit('back')"
            />
          </section>
        </UICard>
      </div>
    </div>
    <slot name="footer" />
  </main>
</template>

<style scoped>
section :deep(h1:focus) {
  outline: none;
}
</style>
