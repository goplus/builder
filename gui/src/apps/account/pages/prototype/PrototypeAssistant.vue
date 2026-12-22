<script setup lang="ts">
import { computed } from 'vue'
import { UIButton, UIFullWidthButton, UIIcon } from '@/components/ui'
import type { PrototypeModel } from './use-prototype'

const props = defineProps<{ model: PrototypeModel }>()
const { state, provider, originName, purposeText } = props.model
const status = computed(() => {
  if (state.helperInvalid)
    return {
      title: '认证链接不可用',
      description: '这个链接已在其他入口配对，请回到原协助入口继续，或在发起入口重新发起验证。',
      icon: 'warning' as const
    }
  const options = {
    succeeded: {
      title: '已完成验证',
      description: `请回到${originName.value}，继续原来的操作。`,
      icon: 'success' as const
    },
    cancelled: {
      title: '已取消验证',
      description: `请回到${originName.value}，重新选择验证方式。`,
      icon: 'info' as const
    },
    failed: {
      title: '验证未完成',
      description: `请回到${originName.value}重试或改用其他方式。`,
      icon: 'warning' as const
    },
    expired: {
      title: '认证链接已失效',
      description: `请回到${originName.value}重新发起验证。`,
      icon: 'clock' as const
    },
    processing: {
      title: '正在验证',
      description: `正在处理验证结果，请稍后回到${originName.value}检查进度。`,
      icon: 'loading' as const
    },
    paired: { title: '继续验证', description: '已配对，无需再次输入校验码。', icon: 'info' as const },
    pending: { title: '等待验证', description: '请在原页面输入校验码，继续验证。', icon: 'clock' as const }
  }
  return options[state.attempt]
})
</script>

<template>
  <div v-if="state.unsupported" class="flex flex-col gap-5">
    <span class="flex h-14 w-14 items-center justify-center rounded-full bg-yellow-100 text-yellow-700"
      ><UIIcon type="warning" class="h-7 w-7"
    /></span>
    <h2 class="m-0 text-2xl font-semibold text-title">请在系统浏览器中验证</h2>
    <p class="m-0 text-sm/6 text-hint-1">
      当前浏览器不支持 {{ provider.label }} 验证。请在系统浏览器打开原链接，并输入原页面的校验码。
    </p>
  </div>
  <div
    v-else-if="state.assistant === 'result'"
    class="flex flex-col items-center gap-5 py-10 text-center"
    role="status"
  >
    <span
      class="flex h-16 w-16 items-center justify-center rounded-full"
      :class="state.attempt === 'succeeded' ? 'bg-turquoise-200 text-turquoise-700' : 'bg-grey-300 text-grey-800'"
      ><UIIcon :type="status.icon" class="h-8 w-8"
    /></span>
    <h2 class="m-0 text-2xl font-semibold text-title">{{ status.title }}</h2>
    <p class="m-0 text-sm/6 text-hint-1">{{ status.description }}</p>
  </div>
  <div v-else class="flex flex-col gap-5">
    <div>
      <h2 class="m-0 text-2xl font-semibold text-title">
        {{
          state.assistant === 'resume'
            ? state.attempt === 'processing'
              ? `等待 ${provider.label} 验证`
              : '继续验证'
            : '确认是你发起的验证'
        }}
      </h2>
      <p class="m-0 mt-2 text-sm/6 text-hint-1">{{ purposeText }}</p>
    </div>
    <section class="rounded-lg border border-grey-400 bg-grey-200 p-4">
      <div class="mb-4 flex items-center gap-3">
        <img :src="provider.logo" alt="" class="h-8 w-8" /><strong class="text-base font-semibold text-title">{{
          provider.label
        }}</strong>
      </div>
      <dl class="m-0 grid grid-cols-[auto_1fr] gap-x-6 gap-y-3 text-sm">
        <dt class="text-hint-1">发起入口</dt>
        <dd class="m-0 text-right text-title">{{ originName }}</dd>
        <template v-if="state.isOAuth"
          ><dt class="text-hint-1">请求方</dt>
          <dd class="m-0 text-right text-title">{{ state.product }}</dd></template
        >
        <dt class="text-hint-1">用途</dt>
        <dd class="m-0 text-right text-title">
          {{ state.purpose === 'login' ? '登录账号' : state.purpose === 'bind' ? '验证待绑定账号' : '验证已有账号' }}
        </dd>
      </dl>
    </section>
    <template v-if="state.assistant === 'pair'">
      <p class="m-0 text-sm/6 text-hint-1">请输入原页面显示的校验码。请勿输入他人提供的校验码。</p>
      <form class="flex flex-col gap-4" @submit.prevent="model.pair">
        <label class="flex flex-col gap-2 text-sm text-title"
          >校验码<input
            v-model="state.enteredCode"
            v-radar="{ name: 'pairing-code-input', label: '校验码', desc: '输入发起入口显示的校验码' }"
            class="pairing-input h-13 w-full rounded-lg border bg-white px-4 text-center font-mono text-xl uppercase tracking-[0.2em]"
            :class="state.codeError !== '' ? 'border-red-500' : 'border-grey-500'"
            name="pairing-code"
            autocomplete="one-time-code"
            placeholder="XXXX XXXX"
            maxlength="12"
            :aria-invalid="state.codeError !== ''"
            :aria-describedby="state.codeError !== '' ? 'pairing-error' : ''"
        /></label>
        <p v-if="state.codeError !== ''" id="pairing-error" class="m-0 text-sm text-red-600" role="alert">
          {{ state.codeError }}
        </p>
        <UIFullWidthButton primary html-type="submit"><span class="text-base">确认并验证</span></UIFullWidthButton>
      </form>
    </template>
    <template v-else>
      <p class="m-0 text-sm/6 text-hint-1">
        {{
          state.attempt === 'processing'
            ? '已打开第三方验证页面，请回到该页面继续完成验证。'
            : '已配对，无需再次输入校验码。点击后继续完成第三方验证。'
        }}
      </p>
      <UIFullWidthButton v-if="state.attempt !== 'processing'" primary @click="model.resumeAssistant"
        ><span class="text-base">继续验证</span></UIFullWidthButton
      >
      <UIButton type="white" class="w-full!" @click="model.cancelAssistant">取消本次验证</UIButton>
    </template>
  </div>
</template>

<style scoped>
.pairing-input:focus-visible {
  outline: 2px solid var(--ui-color-turquoise-600);
  outline-offset: 2px;
}
</style>
