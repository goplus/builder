<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import { UIFullWidthButton, UIModalDialog, UIModalClose } from '@/components/ui'

import type { ProviderName } from './PrototypeMethods.vue'
import PrototypeIdentity from './PrototypeIdentity.vue'
import { providerDetails, type AuthenticationResult, type DemoAccount } from './model'

const props = defineProps<{
  visible: boolean
  provider: ProviderName
  result: AuthenticationResult
  accounts: DemoAccount[]
}>()
const emit = defineEmits<{ continue: [result: AuthenticationResult]; cancel: [] }>()
const selectedResult = ref<AuthenticationResult>(props.result)
const provider = computed(() => providerDetails[props.provider])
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
    <div class="flex max-h-[calc(100dvh-32px)] flex-col gap-4 overflow-y-auto p-6">
      <header class="flex items-center justify-between gap-4">
        <span class="text-sm text-hint-1">原型评审 · 模拟第三方返回</span>
        <UIModalClose size="large" @click="emit('cancel')" />
      </header>
      <div>
        <h2 class="m-0 text-2xl font-semibold text-title">{{ provider.label }} · 模拟验证结果</h2>
        <p class="m-0 mt-2 text-sm text-hint-1">选择返回的账号。仅用于 Demo，不会访问真实服务。</p>
      </div>
      <div class="flex shrink-0 flex-col gap-3">
        <button
          v-radar="{
            name: 'provider-result-option',
            label: '未绑定的身份',
            desc: 'Select an identity without an XBuilder account'
          }"
          type="button"
          class="w-full rounded-lg border px-4 text-left transition-colors"
          :class="
            selectedResult === 'unbound'
              ? 'border-primary-500 bg-primary-100'
              : 'border-grey-400 bg-grey-200 hover:border-grey-700'
          "
          :aria-pressed="selectedResult === 'unbound'"
          @click="selectedResult = 'unbound'"
        >
          <PrototypeIdentity
            plain
            heading="未绑定的身份"
            :platform="provider.label"
            name="Rowan"
            initial="R"
            tone="purple"
          />
        </button>
        <button
          v-for="item in accounts"
          :key="item.id"
          v-radar="{
            name: 'provider-result-option',
            label: item.name,
            desc: 'Select the account returned by the provider',
            attrs: { name: item.id }
          }"
          type="button"
          class="w-full rounded-lg border px-4 text-left transition-colors"
          :class="
            selectedResult === item.id
              ? 'border-primary-500 bg-primary-100'
              : 'border-grey-400 bg-grey-200 hover:border-grey-700'
          "
          :aria-pressed="selectedResult === item.id"
          @click="selectedResult = item.id"
        >
          <PrototypeIdentity
            plain
            :name="item.name"
            :username="item.username"
            :initial="item.initial"
            :tone="item.tone"
          />
        </button>
      </div>
      <UIFullWidthButton
        v-radar="{
          name: 'provider-result-continue',
          label: '继续到账号流程',
          desc: 'Continue with the simulated verification result'
        }"
        primary
        class="shrink-0"
        @click="emit('continue', selectedResult)"
        >继续到账号流程</UIFullWidthButton
      >
      <UIFullWidthButton
        v-radar="{
          name: 'provider-result-cancel',
          label: '取消本次验证',
          desc: 'Cancel the simulated third-party verification'
        }"
        class="shrink-0"
        @click="emit('cancel')"
        >取消本次验证</UIFullWidthButton
      >
    </div>
  </UIModalDialog>
</template>
