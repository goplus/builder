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
  appName?: string
  appLogo?: string
  back?: boolean
  backLabel?: string
  backDisabled?: boolean
  cancelLabel?: string | null
  management?: boolean
  showBrand?: boolean
  hideIllustration?: boolean
}>()
defineEmits<{ back: []; cancel: [] }>()
const i18n = useI18n()
const { lang } = i18n
const application = computed(() => props.appName ?? 'XBuilder')
const signInTitle = computed(() => i18n.t({ zh: '登录 ' + application.value, en: 'Sign in to ' + application.value }))
const narrow = useResponsive('mobile')
const mobile = computed(() => isMobile() || narrow.value)
const backgroundImage = computed(() => {
  if (!mobile.value) return `url("${bg}")`
  return props.hideIllustration ? `url("${mobileBg}")` : `url("${mobileArt}"), url("${mobileBg}")`
})
const split = computed(() => !mobile.value && !props.management && (!props.hideIllustration || props.step === 'other'))
const accountPage = computed(() => props.showBrand || (props.management && props.step !== 'providerChoice'))
const compactCard = computed(
  () =>
    props.management ||
    (props.hideIllustration && (props.showBrand || ['login', 'current', 'password'].includes(props.step)))
)
const wideCard = computed(
  () => compactCard.value && !split.value && ['manage', 'add', 'remove', 'providerChoice'].includes(props.step)
)
const splitCard = 'max-w-250 min-h-150'
const simulatedCard = 'max-w-120 min-h-120'
const loginContent = { mobile: 'max-w-[335px]', desktop: 'max-w-[378px]' }
const cardSize = computed(() => {
  if (wideCard.value) return 'max-w-160'
  if (mobile.value) return props.management ? 'max-w-250' : 'max-w-96'
  if (split.value) return splitCard
  if (compactCard.value) return 'max-w-120'
  return simulatedCard
})
const entry = computed(() => props.step === 'login' || props.step === 'current')
const showLogo = computed(() => entry.value || props.step === 'other' || (split.value && props.step === 'password'))
const contentWidth = computed(() => {
  if (wideCard.value) return 'max-w-148'
  if (compactCard.value && !split.value) return 'max-w-112'
  if (entry.value || props.step === 'other' || props.step === 'password' || props.step === 'proof') {
    // Keep the original sign-in width (295px / 330px) plus the section's horizontal padding.
    return mobile.value ? loginContent.mobile : loginContent.desktop
  }
  return 'max-w-112'
})
const navButton =
  'absolute top-4 flex size-8 cursor-pointer items-center justify-center rounded-full border-none bg-transparent p-0 text-hint-1 transition-colors duration-200 hover:bg-grey-400 active:bg-grey-500'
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
      <div v-if="accountPage" class="mr-auto flex items-center gap-2 text-base text-text">
        <img :src="logo" class="size-6" alt="" />
        <span class="translate-y-px">{{ $t({ zh: 'XBuilder 账号', en: 'XBuilder Account' }) }}</span>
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
          compactCard && 'rounded-[var(--ui-border-radius-account)]',
          mobile && !management
            ? 'bg-transparent shadow-none'
            : 'rounded-[var(--ui-border-radius-account)] bg-grey-100 account-card',
          split ? 'grid grid-cols-2' : 'flex items-center'
        ]"
      >
        <div v-if="split" class="my-18 flex items-center justify-center border-r border-dividing-line-2">
          <span v-if="showLogo" aria-hidden="true" class="absolute top-8 left-15 account-login-title">
            {{ $t({ zh: '登录', en: 'Sign In' }) }}
          </span>
          <img :src="art" alt="" class="w-full max-w-118" />
        </div>
        <section
          ref="content"
          class="account-content mx-auto flex w-full min-w-0 flex-col justify-center gap-(--content-gap)"
          :class="[
            mobile ? 'px-5' : 'px-6',
            compactCard || !mobile ? 'py-8' : !showLogo && cancelLabel ? 'pt-14 pb-7' : 'py-7',
            split && step === 'current' && 'has-[>[role=status]]:pt-18',
            !compactCard && (mobile || entry) ? '[--content-gap:--spacing(5)]' : '[--content-gap:--spacing(6)]',
            split && step === 'password' && 'password-entry',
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
          <div v-if="entry" class="flex flex-col items-center gap-3" :class="!compactCard && 'mb-11'">
            <img :src="appLogo ?? logo" alt="" class="size-18" :class="compactCard && step === 'login' && 'mt-3'" />
            <h1 class="m-0 text-center account-product-title" :aria-label="signInTitle">
              {{ split ? application : signInTitle }}
            </h1>
          </div>
          <img
            v-else-if="showLogo"
            :src="step === 'password' ? appLogo ?? logo : logo"
            alt=""
            class="account-logo self-center"
            :class="step === 'other' ? 'size-12' : 'size-18'"
          />
          <slot />
          <AccountBack
            v-if="back"
            :label="backLabel"
            class="step-actions"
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
.account-card {
  box-shadow: var(--ui-box-shadow-account);
}

.account-login-title {
  font-size: 26px;
  line-height: 36px;
}

.account-content :deep(.account-product-title) {
  font-size: 24px;
  line-height: 28px;
  font-weight: 600;
}

.account-content:has(> .account-logo, > .step-actions) {
  gap: 0;
}

.account-content:where(:has(> .account-logo, > .step-actions)) > :deep(:where(:not(.absolute) + *)) {
  margin-top: var(--content-gap);
}

.account-content > .account-logo + :deep(h1) {
  margin-top: var(--ui-spacing-lg);
}

.account-content > :deep(.step-actions:last-child) {
  margin-top: var(--ui-spacing-xl);
}

.account-content.password-entry > :deep(h1 + form) {
  margin-top: calc(var(--ui-spacing-xl) * 4);
}

.mobile-background {
  --illustration-width: min(100%, 390px, 46dvh);
  background-position:
    center top,
    center;
  background-size:
    var(--illustration-width) auto,
    cover;
}

section :deep(h1:focus) {
  outline: none;
}
</style>
