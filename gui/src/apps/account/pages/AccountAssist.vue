<script setup lang="ts">
import { ref } from 'vue'

import { UIButton, UITextInput } from '@/components/ui'

const props = defineProps<{ en: boolean; icon: string }>()
const emit = defineEmits<{ confirm: [] }>()
const t = (zh: string, en: string) => (props.en ? en : zh)
const stage = ref<'start' | 'browser' | 'verified' | 'review'>('start')
const code = ref('VFKQ WXRP')
const input = ref('')
const pending = ref(false)
const mismatch = ref(false)

function restart() {
  code.value = code.value === 'VFKQ WXRP' ? 'WJHT FQKC' : 'VFKQ WXRP'
  pending.value = false
  input.value = ''
  mismatch.value = false
  stage.value = 'start'
}

function verify() {
  mismatch.value = input.value.toUpperCase().replace(/\s/g, '') !== code.value.replace(' ', '')
  if (!mismatch.value) stage.value = 'verified'
}
</script>

<template>
  <section class="flex flex-col gap-4 text-base text-text" aria-live="polite">
    <div class="flex items-center gap-2 text-sm text-primary-700">
      <img class="size-5" :src="icon" alt="" />
      {{
        stage === 'start' || stage === 'review'
          ? t('XBuilder 主小程序', 'XBuilder mini program')
          : t('系统浏览器', 'System browser')
      }}
    </div>
    <template v-if="stage === 'start'">
      <h1 class="m-0 text-2xl text-title">
        {{ t('在浏览器中验证 GitHub 账号', 'Verify with GitHub in a browser') }}
      </h1>
      <p class="m-0">
        {{
          t(
            '绑定微信前，请先验证已有的 XBuilder 账号。在浏览器中输入下方校验码，验证完成后回到这里。',
            'Verify your existing XBuilder account before linking WeChat. Enter this code in your browser, then return here.'
          )
        }}
      </p>
      <div class="rounded-md bg-primary-100 p-4 text-center">
        <div class="text-sm">{{ t('校验码', 'Verification code') }}</div>
        <strong class="mt-2 block font-code text-2xl text-title">{{ code }}</strong>
      </div>
      <UIButton
        type="primary"
        size="large"
        class="w-full px-2"
        @click="
          () => {
            stage = 'browser'
            pending = false
          }
        "
        >{{ t('在浏览器中打开', 'Open in browser') }}</UIButton
      >
      <div v-if="pending" role="status">
        {{
          t('还没收到验证结果，请先在浏览器中完成验证。', 'No result yet. Finish verification in your browser first.')
        }}
      </div>
      <div class="flex flex-wrap justify-between gap-2">
        <button
          class="link-boring cursor-pointer border-none bg-transparent py-2 text-base text-text"
          @click="pending = true"
        >
          {{ t('检查验证结果', 'Check result') }}
        </button>
        <button class="link-boring cursor-pointer border-none bg-transparent py-2 text-base text-text" @click="restart">
          {{ t('重新发起验证', 'Start over') }}
        </button>
      </div>
    </template>
    <form v-else-if="stage === 'browser'" class="flex flex-col gap-4" @submit.prevent="verify">
      <h1 class="m-0 text-2xl text-title">{{ t('核对登录请求', 'Review sign-in request') }}</h1>
      <p class="m-0">
        {{
          t(
            '你正在 XBuilder 主小程序中登录 XAtom。请用 GitHub 验证要绑定微信的 XBuilder 账号。如果不是你发起的请求，请关闭此页面。',
            'To sign in to XAtom from the XBuilder mini program, verify the account you want to link to WeChat. Close this page if you didn’t start this request.'
          )
        }}
      </p>
      <label class="flex flex-col gap-2 text-title">
        {{ t('输入小程序中的 8 位校验码', 'Enter the 8-letter code from the mini program') }}
        <UITextInput v-model:value="input" size="large" placeholder="XXXX XXXX" @update:value="mismatch = false" />
      </label>
      <span v-if="mismatch" role="alert" class="text-danger-600">{{
        t('校验码不匹配，请回到小程序核对。', 'Code mismatch. Check the code in the mini program.')
      }}</span>
      <UIButton type="primary" size="large" html-type="submit" class="w-full px-2">{{
        t('使用 GitHub 验证', 'Verify with GitHub')
      }}</UIButton>
      <button
        type="button"
        class="link-boring cursor-pointer border-none bg-transparent py-2 text-base text-text"
        @click="stage = 'start'"
      >
        {{ t('返回小程序查看校验码', 'View code in mini program') }}
      </button>
    </form>
    <template v-else-if="stage === 'verified'">
      <h1 class="m-0 text-2xl text-title">
        {{ t('GitHub 验证成功', 'GitHub account verified') }}
      </h1>
      <p class="m-0">
        {{
          t(
            '请回到 XBuilder 主小程序，确认是否使用本次验证结果。',
            'Return to the XBuilder mini program to review this result.'
          )
        }}
      </p>
      <UIButton type="primary" size="large" class="w-full px-2" @click="stage = 'review'">{{
        t('返回小程序', 'Return to mini program')
      }}</UIButton>
    </template>
    <template v-else>
      <h1 class="m-0 text-2xl text-title">
        {{ t('使用这个 GitHub 账号吗？', 'Use this GitHub account?') }}
      </h1>
      <div class="flex items-center gap-3 rounded-md bg-grey-200 p-4 text-title">
        <img :src="icon" alt="GitHub" class="size-8" />
        <strong>jia-dev</strong>
      </div>
      <p class="m-0">
        {{
          t(
            '确认后，你可以核对要绑定微信的 XBuilder 账号。',
            'Next, review the XBuilder account you want to link to WeChat.'
          )
        }}
      </p>
      <UIButton type="primary" size="large" class="w-full px-2" @click="emit('confirm')">{{
        t('确认使用', 'Use this account')
      }}</UIButton>
      <button class="link-boring cursor-pointer border-none bg-transparent py-2 text-base text-text" @click="restart">
        {{ t('重新发起验证', 'Start over') }}
      </button>
    </template>
  </section>
</template>
