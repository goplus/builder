<script setup lang="ts">
import { computed } from 'vue'
import { UIIcon } from '@/components/ui'
import illustrationUrl from '@/components/account/sign-in/illustration.svg'
import mobileIllustrationUrl from '@/components/account/sign-in/illustration-mobile.svg'

const props = withDefaults(
  defineProps<{
    container: 'mini' | 'half' | 'browser' | 'desktop' | 'native'
    title?: string
    chromeLabel?: string
    loginBackground?: boolean
    fullSize?: boolean
  }>(),
  {
    title: 'XBuilder 账号',
    chromeLabel: undefined,
    loginBackground: false,
    fullSize: false
  }
)
defineEmits<{ close: [] }>()
const mobileLogin = computed(() => props.loginBackground && props.container !== 'desktop')
const mobileLoginStyle = {
  backgroundImage: `url("${mobileIllustrationUrl}")`
}
</script>

<template>
  <div
    class="demo-device"
    :class="[
      container === 'desktop' ? 'desktop-device' : 'phone-device',
      { 'half-device': container === 'half', 'full-size-device': fullSize }
    ]"
  >
    <div
      v-if="container !== 'desktop'"
      class="device-chrome flex min-h-12 shrink-0 items-center justify-between gap-2 border-b border-grey-400 bg-white px-4 py-2.5"
    >
      <span class="text-xs font-medium text-grey-900">{{
        chromeLabel ?? (container === 'mini' || container === 'half' ? 'XBuilder' : 'account.xbuilder.com')
      }}</span>
      <div
        v-if="container === 'mini' || container === 'half'"
        class="flex h-7 items-center gap-3 rounded-full border border-grey-500 px-3 text-grey-900"
        aria-hidden="true"
      >
        <span class="text-base leading-none">···</span
        ><span class="h-3 w-3 rounded-full border-2 border-grey-800"></span>
      </div>
      <button
        v-else-if="container === 'native'"
        v-radar="{ name: 'close-authentication-window', label: '关闭系统认证窗口', desc: '' }"
        type="button"
        class="min-h-8 cursor-pointer rounded border-0 bg-transparent px-2 text-sm text-turquoise-700 hover:bg-turquoise-100"
        @click="$emit('close')"
      >
        完成</button
      ><UIIcon v-else type="statePrivate" class="h-4 w-4 text-grey-700" />
    </div>
    <div v-if="container === 'half'" class="host-preview flex min-h-28 shrink-0 flex-col justify-center px-6 py-4">
      <span class="text-2xl font-semibold text-purple-700">XAtom</span
      ><span class="mt-2 text-xs text-grey-800">等待登录结果</span>
    </div>
    <div
      class="account-surface"
      :class="[container === 'desktop' ? 'desktop-surface' : 'phone-surface', { 'mobile-login-surface': mobileLogin }]"
      :style="mobileLogin ? mobileLoginStyle : null"
    >
      <div
        v-if="container === 'desktop'"
        class="account-illustration relative hidden border-r border-grey-400 tablet:block"
        :style="{ backgroundImage: `url(${illustrationUrl})` }"
      >
        <h2 class="absolute top-7 left-9 m-0 text-[26px] font-normal text-title">{{ title }}</h2>
      </div>
      <div class="account-scroll" tabindex="0">
        <div class="account-content">
          <slot></slot>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.demo-device {
  display: flex;
  min-width: 0;
  width: 100%;
  max-width: 100%;
  flex-direction: column;
  overflow: hidden;
  background: var(--ui-color-grey-100);
  box-shadow:
    0 16px 40px -16px rgb(64 186 196 / 20%),
    0 1px 3px rgb(0 0 0 / 3%);
}
.phone-device {
  height: clamp(580px, calc(100dvh - 200px), 760px);
  border: 4px solid rgb(255 255 255 / 80%);
  border-radius: 20px;
}
.desktop-device {
  min-height: 600px;
  border-radius: 16px;
  background: rgb(255 255 255 / 85%);
}
.account-surface {
  min-height: 0;
  flex: 1 1 0;
}
.phone-surface {
  display: flex;
}
.mobile-login-surface {
  background-color: var(--ui-color-grey-100);
  background-position: center top;
  background-repeat: no-repeat;
  background-size: 100% auto;
}
.mobile-login-surface .account-content {
  padding-bottom: 8px;
}
.account-scroll {
  min-width: 0;
  min-height: 0;
  flex: 1 1 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
}
.account-content {
  width: 100%;
  padding: 20px 20px 24px;
}
.desktop-surface {
  display: grid;
  grid-template-columns: 1fr 1fr;
  min-height: 600px;
}
.account-illustration {
  background-position: center;
  background-repeat: no-repeat;
  background-size: min(100%, 472px);
}
.desktop-surface .account-scroll {
  display: flex;
  max-height: 720px;
}
.desktop-surface .account-content {
  width: 100%;
  max-width: 416px;
  margin: auto;
  padding: 40px;
}
.half-device {
  background: var(--ui-color-purple-100);
}
.half-device .account-surface {
  overflow: hidden;
  border-top: 1px solid var(--ui-color-grey-400);
  border-radius: 20px 20px 0 0;
  background-color: var(--ui-color-grey-100);
}
.host-preview {
  background: linear-gradient(135deg, var(--ui-color-purple-100), var(--ui-color-blue-100));
}
@media (max-width: 767px) {
  .desktop-surface {
    display: flex;
    min-height: 0;
  }
  .desktop-surface .account-content {
    padding: 24px 20px;
  }
  .desktop-surface .account-scroll {
    max-height: none;
  }
  .phone-device {
    height: 690px;
    border-width: 3px;
    border-radius: 18px;
  }
}
.full-size-device {
  height: 100%;
  min-height: 0;
  border: 0;
  border-radius: 0;
  box-shadow: none;
}
.full-size-device .desktop-surface {
  min-height: 0;
}
.full-size-device .desktop-surface .account-scroll {
  max-height: none;
}
</style>
