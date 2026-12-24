<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import { UIButton, UIFullWidthButton, UIIcon, UIModalDialog, UIModalClose } from '@/components/ui'

import wechatLogo from '@/components/account/sign-in/provider-button/wechat-colorful.svg'
import qqLogo from '@/components/account/sign-in/provider-button/qq-colorful.svg'
import githubLogo from '@/components/account/sign-in/provider-button/github-colorful.svg'
import googleLogo from '@/components/account/sign-in/provider-button/google-colorful.svg'
import appleLogo from '@/components/account/sign-in/provider-button/apple-colorful.svg'
import xLogo from '@/components/account/sign-in/provider-button/x-colorful.svg'

import type { ProviderName } from './PrototypeMethods.vue'

type AuthenticationResult = 'bound' | 'unbound'

const props = defineProps<{
  visible: boolean
  provider: ProviderName
  result: AuthenticationResult
}>()

const emit = defineEmits<{
  continue: [result: AuthenticationResult]
  cancel: []
}>()

const providerDetails: Record<ProviderName, { label: string; logo: string }> = {
  wechat: { label: '微信', logo: wechatLogo },
  qq: { label: 'QQ', logo: qqLogo },
  github: { label: 'GitHub', logo: githubLogo },
  google: { label: 'Google', logo: googleLogo },
  apple: { label: 'Apple', logo: appleLogo },
  x: { label: 'X', logo: xLogo }
}

const provider = computed(() => providerDetails[props.provider])
const selectedResult = ref<AuthenticationResult>(props.result)

watch(
  () => [props.visible, props.result] as const,
  ([visible, result]) => {
    if (visible) selectedResult.value = result
  }
)
</script>

<template>
  <UIModalDialog
    :visible="visible"
    size="medium"
    class="w-160! max-w-[calc(100vw-32px)]!"
    @update:visible="emit('cancel')"
  >
    <div class="flex max-h-[calc(100vh-32px)] flex-col gap-5 overflow-y-auto p-6">
      <header class="flex items-center justify-between gap-4">
        <div class="flex items-center gap-2 text-base text-grey-800">
          <UIIcon type="tutorial" class="h-5 w-5" />
          <span>原型评审 · 模拟第三方返回</span>
        </div>
        <UIModalClose size="large" @click="emit('cancel')" />
      </header>

      <div>
        <h2 class="m-0 text-2xl font-semibold text-grey-1000">{{ provider.label }} · 模拟验证结果</h2>
        <p class="m-0 mt-2 text-base text-grey-800">仅模拟第三方返回，不会访问真实服务。</p>
      </div>

      <div class="flex flex-col gap-3">
        <button
          v-radar="{ name: 'provider-result-option', desc: 'Select the existing account result' }"
          type="button"
          class="flex w-full items-center gap-3 rounded-md border px-4 py-3 text-left transition-colors"
          :class="
            selectedResult === 'bound'
              ? 'border-turquoise-500 bg-turquoise-100'
              : 'border-grey-500 hover:border-grey-800'
          "
          :aria-pressed="selectedResult === 'bound'"
          @click="selectedResult = 'bound'"
        >
          <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-grey-300">
            <img :src="provider.logo" :alt="provider.label" class="h-6 w-6" />
          </div>
          <div class="min-w-0 flex-1">
            <div class="text-base font-medium text-grey-1000">已有账号</div>
            <div class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-base text-grey-900">
              <span class="flex h-9 w-9 items-center justify-center rounded-full bg-turquoise-200 text-turquoise-600">
                J
              </span>
              <span>Jia Lin</span>
              <span class="text-grey-800">@qq-04a48db3648af7a1</span>
            </div>
          </div>
        </button>

        <button
          v-radar="{ name: 'provider-result-option', desc: 'Select the no-account result' }"
          type="button"
          class="flex w-full items-center gap-3 rounded-md border px-4 py-3 text-left transition-colors"
          :class="
            selectedResult === 'unbound'
              ? 'border-turquoise-500 bg-turquoise-100'
              : 'border-grey-500 hover:border-grey-800'
          "
          :aria-pressed="selectedResult === 'unbound'"
          @click="selectedResult = 'unbound'"
        >
          <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-grey-300">
            <img :src="provider.logo" :alt="provider.label" class="h-6 w-6" />
          </div>
          <div class="min-w-0 flex-1">
            <div class="text-base font-medium text-grey-1000">没有账号</div>
            <div class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-base text-grey-900">
              <span class="flex h-9 w-9 items-center justify-center rounded-full bg-purple-200 text-purple-600">R</span>
              <span>Rowan</span>
              <span class="text-grey-800">第三方身份</span>
            </div>
          </div>
        </button>
      </div>

      <div class="flex flex-col gap-3">
        <UIFullWidthButton
          v-radar="{ name: 'provider-result-continue', desc: 'Continue from the simulated third-party result' }"
          primary
          @click="emit('continue', selectedResult)"
        >
          {{ selectedResult === 'bound' ? '继续到账号流程' : '进入创建账号流程' }}
        </UIFullWidthButton>
        <UIButton
          v-radar="{ name: 'provider-result-cancel', desc: 'Cancel the simulated third-party verification' }"
          class="w-full!"
          type="white"
          @click="emit('cancel')"
        >
          取消本次验证
        </UIButton>
      </div>

      <p class="m-0 text-center text-sm text-hint-1">确认后将进入 XBuilder 账号流程页面。</p>
    </div>
  </UIModalDialog>
</template>
