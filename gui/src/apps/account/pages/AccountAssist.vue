<script setup lang="ts">
import { computed, ref } from 'vue'
import { spacingTextZh } from '@/utils/utils'

import AccountButton from '@/components/account/AccountButton.vue'
import AccountBack from '@/components/account/sign-in/AccountBack.vue'
import { UIIcon, UITextInput } from '@/components/ui'

const props = defineProps<{
  en: boolean
  icon: string
  provider: string
  accounts: { nickname: string; account: string | null }[]
  bindingProvider: string | null
  bindingNickname: string | null
}>()
const emit = defineEmits<{ confirm: []; back: [] }>()
const t = (zh: string, en: string) => (props.en ? en : zh)
const stage = defineModel<'start' | 'browser' | 'verified' | 'review'>('stage', { required: true })
const code = defineModel<string>('code', { required: true })
const accountIndex = defineModel<number>('accountIndex', { required: true })
const selected = computed(() => props.accounts[accountIndex.value])
const switching = ref(false)
const input = ref('')
const mismatch = ref(false)
const copyState = ref<'idle' | 'copying' | 'failed'>('idle')

async function openBrowser() {
  if (copyState.value === 'idle') {
    copyState.value = 'copying'
    try {
      await navigator.clipboard.writeText(code.value)
      copyState.value = 'idle'
    } catch {
      copyState.value = 'failed'
      return
    }
  }
  stage.value = 'browser'
}

function restart() {
  code.value = code.value === 'VFKQ WXRP' ? 'WJHT FQKC' : 'VFKQ WXRP'
  copyState.value = 'idle'
  input.value = ''
  mismatch.value = false
  stage.value = 'start'
}

function switchAccount() {
  switching.value = true
  accountIndex.value = accountIndex.value === 0 ? 1 : 0
  restart()
}

function back() {
  if (stage.value !== 'browser') return emit('back')
  copyState.value = 'idle'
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
  <section class="flex flex-col gap-5 text-center text-base text-text" aria-live="polite">
    <div class="flex items-center justify-center gap-2 text-sm text-primary-700">
      <img class="size-5" :src="icon" alt="" />
      <span v-if="stage === 'start'">{{ t('第 1 步 · XBuilder 小程序', 'Step 1 · XBuilder mini program') }}</span>
      <span v-else-if="stage === 'review'">{{ t('第 3 步 · XBuilder 小程序', 'Step 3 · XBuilder mini program') }}</span>
      <span v-else>{{ t('第 2 步 · 浏览器', 'Step 2 · Browser') }}</span>
    </div>
    <template v-if="stage === 'start'">
      <h1 class="m-0 text-[24px]/8 font-semibold text-balance text-title">
        {{ switching ? t('验证另一个账号', 'Verify another account') : t('验证你的账号', 'Verify your account') }}
      </h1>
      <p v-if="copyState === 'failed'" class="m-0 -mt-2 mb-3 text-balance leading-6" role="status">
        {{
          t(
            '没能复制。请记下这 8 个字母，再到浏览器中输入。',
            'Couldn’t copy the code. Write down the 8 letters and enter them in your browser.'
          )
        }}
      </p>
      <p v-else class="m-0 -mt-2 mb-3 text-balance leading-6">
        {{
          t(
            `在浏览器中粘贴校验码，使用 ${provider} 完成验证。`,
            `Paste the code in your browser and verify with ${provider}.`
          )
        }}
      </p>
      <div class="flex flex-wrap items-center justify-evenly gap-1 rounded-md bg-primary-100 px-2 py-1">
        <strong class="select-all whitespace-nowrap font-code text-2xl text-title">{{ code }}</strong>
        <button
          type="button"
          class="flex min-h-11 cursor-pointer items-center gap-1 border-none bg-transparent px-1 text-sm text-primary-700"
          :disabled="copyState === 'copying'"
          @click="restart"
        >
          <UIIcon type="reload" class="size-4" />{{ t('换一个', 'New code') }}
        </button>
      </div>
      <AccountButton sign-in primary :disabled="copyState === 'copying'" @click="openBrowser">
        {{ copyState === 'failed' ? t('打开浏览器', 'Open browser') : t('复制并打开浏览器', 'Copy and open browser') }}
      </AccountButton>
    </template>
    <form v-else-if="stage === 'browser'" class="flex flex-col gap-5" @submit.prevent="verify">
      <h1 class="m-0 text-[24px]/8 font-semibold text-balance text-title">
        {{
          copyState === 'failed'
            ? t('输入刚才记下的校验码', 'Enter the code you wrote down')
            : t('粘贴刚才复制的校验码', 'Paste the code you just copied')
        }}
      </h1>
      <p class="m-0 -mt-2 mb-3 text-balance leading-6">
        {{ t('只用你在 XBuilder 小程序里看到的校验码。', 'Only use the code from your own XBuilder mini program.') }}
        <span class="block">{{
          t('如果不是你在登录，请关闭页面。', 'Close this page if you didn’t start this sign-in.')
        }}</span>
      </p>
      <label class="text-left">
        <span class="sr-only">{{ t('校验码', 'Verification code') }}</span>
        <UITextInput v-model:value="input" size="large" placeholder="XXXX XXXX" @update:value="mismatch = false" />
      </label>
      <span v-if="mismatch" role="alert" class="-mt-3 text-left text-sm text-danger-600">{{
        t('校验码不匹配，请点「返回」核对。', 'The code doesn’t match. Go back to check it.')
      }}</span>
      <label v-if="switching" class="flex items-center justify-between gap-2 text-sm">
        {{ t(`选择 ${provider} 账号`, `Choose a ${provider} account`) }}
        <select
          v-model="accountIndex"
          class="min-h-10 rounded-md border border-grey-500 bg-white px-3 text-base text-title"
        >
          <option v-for="(item, i) in accounts" :key="i" :value="i">{{ item.nickname }}</option>
        </select>
      </label>
      <AccountButton sign-in primary html-type="submit">{{
        t(`使用 ${provider} 验证`, `Verify with ${provider}`)
      }}</AccountButton>
    </form>
    <template v-else-if="stage === 'verified'">
      <h1 class="m-0 text-[24px]/8 font-semibold text-balance text-title">
        {{ t(`${provider} 验证成功`, `${provider} account verified`) }}
      </h1>
      <p class="m-0 -mt-2 mb-3 text-balance leading-6">
        {{ t('回到 XBuilder 小程序，确认你的账号。', 'Return to the XBuilder mini program to check your account.') }}
      </p>
      <AccountButton sign-in primary @click="stage = 'review'">{{
        t('返回 XBuilder 小程序', 'Return to XBuilder mini program')
      }}</AccountButton>
    </template>
    <template v-else>
      <h1 class="m-0 text-[24px]/8 font-semibold text-balance text-title">
        {{
          bindingProvider
            ? t('这是你以前的账号吗？', 'Is this your previous account?')
            : t(`使用这个 ${provider} 账号吗？`, `Use this ${provider} account?`)
        }}
      </h1>
      <div class="flex flex-col gap-2 rounded-md bg-grey-200 p-4 text-title">
        <div class="flex items-center justify-center gap-2">
          <img :src="icon" alt="" class="size-6" />
          <strong>{{ provider }} · {{ selected.nickname }}</strong>
        </div>
        <p v-if="selected.account" class="m-0 text-sm">XBuilder · {{ selected.account }}</p>
        <p v-if="bindingProvider && bindingNickname" class="m-0 border-t border-grey-500 pt-2 text-sm">
          {{ t('将添加的登录方式', 'Sign-in method to add') }} · {{ bindingProvider }} · {{ bindingNickname }}
        </p>
      </div>
      <p v-if="bindingProvider" class="m-0 text-balance">
        {{
          t(
            spacingTextZh(`以后用${bindingProvider}登录，也能看到以前的作品。取消这次登录不会撤销添加。`),
            `Link ${bindingProvider} to open your projects next time. Canceling sign-in won’t undo this.`
          )
        }}
      </p>
      <AccountButton sign-in primary @click="emit('confirm')">
        {{
          bindingProvider
            ? t(spacingTextZh(`确认添加${bindingProvider}`), `Link ${bindingProvider}`)
            : t('确认使用', 'Use this account')
        }}
      </AccountButton>
      <button
        class="link-boring cursor-pointer border-none bg-transparent py-2 text-base not-hover:not-active:text-text"
        @click="switchAccount"
      >
        {{ t('换一个账号', 'Choose another account') }}
      </button>
    </template>
    <AccountBack v-if="stage !== 'verified'" @click="back" />
  </section>
</template>
