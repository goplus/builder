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
  hideIllustration?: boolean
}>()
defineEmits<{ back: []; cancel: [] }>()
const i18n = useI18n()
const { lang } = i18n
const narrow = useResponsive('mobile')
const mobile = computed(() => isMobile() || narrow.value)
const backgroundImage = computed(() => {
  if (!mobile.value) return `url("${bg}")`
  return props.hideIllustration ? `url("${mobileBg}")` : `url("${mobileArt}"), url("${mobileBg}")`
})
const split = computed(() => !mobile.value && !props.management && (!props.hideIllustration || props.step === 'other'))
const cardSize = computed(() => {
  if (mobile.value) return props.management ? 'max-w-250' : 'max-w-96'
  if (split.value) return 'max-w-250 min-h-150'
  if (props.step === 'verify') return 'max-w-128'
  return props.step === 'manage' ? 'max-w-184 min-h-120' : 'max-w-128 min-h-120'
})
const entry = computed(() => props.step === 'login' || props.step === 'current')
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
const content = ref<HTMLElement | null>(null)

watch(
  () => props.step,
  () => {
    const heading = content.value?.querySelector('h1')
    if (heading != null) {
      heading.tabIndex = -1
      heading.focus({ preventScroll: true })
    }
    window.scrollTo(0, 0)
  },
  { flush: 'post' }
)
</script>

<template>
  <main
    :lang="lang"
    class="flex min-h-screen min-h-dvh flex-col bg-[#eff3fd] bg-no-repeat text-base text-title [overflow-wrap:anywhere]"
    :class="mobile && !hideIllustration ? 'mobile-background' : 'bg-cover bg-center'"
    :style="{ backgroundImage }"
  >
    <header class="flex items-center justify-end px-4 py-2 tablet:px-8 tablet:py-0">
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
      class="flex flex-1 items-center justify-center px-3 py-3 tablet:px-8"
      :class="{ 'tablet:mb-12': !$slots.footer }"
    >
      <UICard
        class="relative w-full"
        :class="[
          cardSize,
          mobile && !management
            ? 'bg-transparent shadow-none'
            : 'rounded-[16px] bg-white shadow-[0_16px_32px_-12px_rgba(64,186,196,0.18)]',
          split ? 'grid grid-cols-2' : 'flex items-center'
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
            mobile && step === 'create' ? 'gap-3' : (mobile && step !== 'add') || entry ? 'gap-5' : 'gap-6',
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
              class="m-0 text-center text-[24px]/7 font-semibold"
              :aria-label="$t({ zh: '登录 XBuilder', en: 'Sign in to XBuilder' })"
            >
              {{ split ? 'XBuilder' : $t({ zh: '登录 XBuilder', en: 'Sign in to XBuilder' }) }}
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
    <slot name="footer" />
  </main>
</template>

<style scoped>
.mobile-background {
  background-position:
    center top,
    center;
  background-size:
    min(100%, 390px, 46dvh) auto,
    cover;
}

section :deep(h1:focus) {
  outline: none;
}
</style>
