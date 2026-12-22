<script setup lang="ts">
import { ref } from 'vue'

import AccountButton from '@/components/account/AccountButton.vue'
import AccountBack from '@/components/account/sign-in/AccountBack.vue'
import { UIButton, UITextInput } from '@/components/ui'

const props = defineProps<{ en: boolean; icon: string }>()
const emit = defineEmits<{ confirm: []; back: [] }>()
const t = (zh: string, en: string) => (props.en ? en : zh)
const stage = defineModel<'start' | 'browser' | 'verified' | 'review'>('stage', { required: true })
const code = defineModel<string>('code', { required: true })
const input = ref('')
const mismatch = ref(false)
const copyState = ref<'idle' | 'copied' | 'failed'>('idle')

async function copyCode() {
  try {
    await navigator.clipboard.writeText(code.value)
    copyState.value = 'copied'
  } catch {
    copyState.value = 'failed'
  }
}

function restart() {
  code.value = code.value === 'VFKQ WXRP' ? 'WJHT FQKC' : 'VFKQ WXRP'
  copyState.value = 'idle'
  input.value = ''
  mismatch.value = false
  stage.value = 'start'
}

function back() {
  if (stage.value === 'start') emit('back')
  else if (stage.value === 'browser') stage.value = 'start'
  else if (stage.value === 'verified') stage.value = 'browser'
  else stage.value = 'verified'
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
      <span v-if="stage === 'start'">{{ t('第 1 步 · XBuilder 小程序', 'Step 1 · XBuilder mini program') }}</span>
      <span v-else-if="stage === 'review'">{{ t('第 3 步 · XBuilder 小程序', 'Step 3 · XBuilder mini program') }}</span>
      <span v-else>{{ t('第 2 步 · 浏览器', 'Step 2 · Browser') }}</span>
    </div>
    <template v-if="stage === 'start'">
      <h1 class="m-0 text-2xl text-title">{{ t('复制或记下这 8 个字母', 'Copy or note these 8 letters') }}</h1>
      <p class="m-0">
        {{
          t(
            '你正在登录 XAtom。请在浏览器中输入校验码，用 GitHub 验证原来的账号。',
            'To sign in to XAtom, enter this code in your browser and verify your account with GitHub.'
          )
        }}
      </p>
      <div class="flex flex-wrap items-center justify-between gap-2 rounded-md bg-primary-100 p-4">
        <strong class="select-all font-code text-2xl text-title">{{ code }}</strong>
        <UIButton type="neutral" size="medium" @click="copyCode">
          {{ copyState === 'copied' ? t('已复制', 'Copied') : t('复制', 'Copy') }}
        </UIButton>
      </div>
      <p v-if="copyState === 'failed'" role="status">
        {{ t('没能复制，请复制或记下这 8 个字母。', 'Couldn’t copy. Write down the 8 letters instead.') }}
      </p>
      <AccountButton primary @click="stage = 'browser'">{{ t('在浏览器中打开', 'Open in browser') }}</AccountButton>
      <button
        class="link-boring cursor-pointer border-none bg-transparent py-2 text-base not-hover:not-active:text-text"
        @click="restart"
      >
        {{ t('换一个校验码', 'Get a new code') }}
      </button>
    </template>
    <form v-else-if="stage === 'browser'" class="flex flex-col gap-4" @submit.prevent="verify">
      <h1 class="m-0 text-2xl text-title">{{ t('确认是你在登录 XAtom', 'Confirm your XAtom sign-in') }}</h1>
      <p class="m-0">
        {{
          t(
            '只输入你自己在 XBuilder 小程序里看到的校验码。如果不是你在登录，请关闭页面。',
            'Only enter the code from your own XBuilder mini program. Close this page if you didn’t start this sign-in.'
          )
        }}
      </p>
      <label class="flex flex-col gap-2 text-title">
        {{ t('输入或粘贴 8 个字母', 'Type or paste the 8 letters') }}
        <UITextInput v-model:value="input" size="large" placeholder="XXXX XXXX" @update:value="mismatch = false" />
      </label>
      <span v-if="mismatch" role="alert" class="text-danger-600">{{
        t('校验码不匹配，请点「返回」核对。', 'The code doesn’t match. Go back to check it.')
      }}</span>
      <AccountButton primary html-type="submit">{{ t('使用 GitHub 验证', 'Verify with GitHub') }}</AccountButton>
    </form>
    <template v-else-if="stage === 'verified'">
      <h1 class="m-0 text-2xl text-title">
        {{ t('GitHub 验证成功', 'GitHub account verified') }}
      </h1>
      <p class="m-0">
        {{ t('回到小程序，看看是不是你要用的账号。', 'Return to the mini program and check the account.') }}
      </p>
      <AccountButton primary @click="stage = 'review'">{{ t('返回小程序', 'Return to mini program') }}</AccountButton>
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
        {{ t('下一步，确认以后是否也用微信登录。', 'Next, decide whether to sign in with WeChat too.') }}
      </p>
      <AccountButton primary @click="emit('confirm')">{{ t('确认使用', 'Use this account') }}</AccountButton>
      <button
        class="link-boring cursor-pointer border-none bg-transparent py-2 text-base not-hover:not-active:text-text"
        @click="restart"
      >
        {{ t('换一个账号', 'Choose another account') }}
      </button>
    </template>
    <AccountBack @click="back" />
  </section>
</template>
