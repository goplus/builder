<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { UICard, UIIcon, UITooltip, useResponsive } from '@/components/ui'
import enIcon from '@/components/navbar/icons/en.svg'
import zhIcon from '@/components/navbar/icons/zh.svg'
import { useI18n } from '@/utils/i18n'
import { isMobile } from '@/utils/ua'

import mobileBg from './bg-mobile.svg'
import bg from './bg.svg'
import mobileArt from './illustration-mobile.svg'
import art from './illustration.svg'
import logo from './logo.svg'

const props = defineProps<{
  step: string
  back?: boolean
  backDisabled?: boolean
  cancelLabel?: string | null
  wide?: boolean
}>()
defineEmits<{ back: []; cancel: [] }>()
const i18n = useI18n()
const { lang } = i18n
const narrow = useResponsive('mobile')
const mobile = computed(() => isMobile() || narrow.value)
const mobileBackground = `url("${mobileArt}"), url("${mobileBg}")`
const showBrand = computed(() => props.step === 'login' || props.step === 'other')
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
    class="flex min-h-screen min-h-dvh flex-col bg-no-repeat text-base text-title [overflow-wrap:anywhere]"
    :class="mobile ? 'mobile-background' : 'bg-cover bg-center'"
    :style="{ backgroundImage: mobile ? mobileBackground : 'url(' + bg + ')' }"
  >
    <header class="flex items-center justify-end px-4 py-2 tablet:px-8 tablet:py-4">
      <div v-if="wide" class="mr-auto flex items-center gap-2.5 text-xl">
        <img :src="logo" class="size-8" alt="" />XBuilder {{ $t({ zh: '账号', en: 'Account' }) }}
      </div>
      <UITooltip placement="bottom">
        <template #trigger>
          <button
            type="button"
            class="flex h-12 cursor-pointer items-center border-none bg-transparent px-3 py-0 hover:bg-grey-400"
            :aria-label="lang === 'en' ? '简体中文' : 'English'"
            @click="i18n.setLang(lang === 'en' ? 'zh' : 'en')"
          >
            <img :src="lang === 'en' ? enIcon : zhIcon" class="size-5" alt="" />
          </button>
        </template>
        {{ $t({ zh: '中文 / English', en: 'English / 中文' }) }}
      </UITooltip>
    </header>
    <div
      class="flex flex-1 items-center justify-center px-3 py-3 tablet:px-8 tablet:py-6"
      :class="{ 'tablet:pb-12': !$slots.footer }"
    >
      <UICard
        :class="[
          'relative w-full rounded-lg shadow-brand',
          wide
            ? 'max-w-[736px]'
            : mobile
              ? 'max-w-[335px] bg-transparent shadow-none'
              : 'max-w-[480px] desktop-large:max-w-[520px]'
        ]"
      >
        <section
          ref="content"
          class="mx-auto flex w-full min-w-0 flex-col justify-center"
          :class="[
            mobile ? 'gap-5 px-5 pb-7' : 'gap-6 px-12 pb-12 desktop-large:px-14',
            !showBrand && (back || cancelLabel) ? 'pt-16' : mobile ? 'pt-7' : 'pt-12'
          ]"
        >
          <button
            v-if="back"
            :disabled="backDisabled"
            type="button"
            :aria-label="$t({ zh: '返回', en: 'Back' })"
            :class="navButton"
            class="left-4"
            @click="$emit('back')"
          >
            <UIIcon type="angleLeft" class="size-6" />
          </button>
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
          <img
            v-if="showBrand"
            :src="mobile ? logo : art"
            alt=""
            class="self-center object-contain"
            :class="mobile ? 'size-18' : 'w-64 max-h-[26dvh] desktop-large:w-72'"
          />
          <slot />
        </section>
      </UICard>
    </div>
    <slot name="footer" />
  </main>
</template>

<style scoped>
.mobile-background {
  background-color: #eff3fd;
  background-position:
    center top,
    center;
  background-size:
    100% auto,
    cover;
}

section :deep(h1:focus) {
  outline: none;
}
</style>
