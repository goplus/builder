<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import AccountButton from '@/components/account/AccountButton.vue'
import type { PasswordSignInPayload } from '@/apis/account'
import { UIIcon, UIForm, UIFormItem, UITextInput, useForm } from '@/components/ui'
import { useI18n } from '@/utils/i18n'
import { useInterval } from '@/utils/utils'

import eyeIconUrl from './eye.svg'
import eyeOffIconUrl from './eye-off.svg'

const props = defineProps<{
  isSubmitting: boolean
  retryAfter: number | null
  verify?: boolean
  targetUsername?: string | null
}>()

const emit = defineEmits<{
  edit: []
  submit: [payload: PasswordSignInPayload]
}>()

const { lang, t } = useI18n()
const showPassword = ref(false)
const retrySecondsRemaining = ref(0)

function updateRetrySecondsRemaining() {
  retrySecondsRemaining.value =
    props.retryAfter == null ? 0 : Math.max(0, Math.ceil((props.retryAfter - Date.now()) / 1000))
}

watch(() => props.retryAfter, updateRetrySecondsRemaining, { immediate: true })

useInterval(updateRetrySecondsRemaining, () => (retrySecondsRemaining.value > 0 ? 1000 : null))

const isSubmitDisabled = computed(() => props.isSubmitting || retrySecondsRemaining.value > 0)
const submitText = computed(() => {
  if (retrySecondsRemaining.value > 0) {
    const minutes = Math.floor(retrySecondsRemaining.value / 60)
    const seconds = retrySecondsRemaining.value % 60
    const countdown = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
    return t({
      en: `Try again in ${countdown}`,
      zh: `${countdown} 后重试`
    })
  }
  if (props.verify) return t({ en: 'Verify', zh: '验证账号' })
  if (props.isSubmitting) return t({ en: 'Signing in…', zh: '登录中…' })
  return t({ en: 'Sign in', zh: '登录' })
})

const form = useForm({
  username: [props.targetUsername ?? '', validateUsername],
  password: ['', validatePassword]
})

watch(lang, () => {
  for (const field of ['username', 'password'] as const) {
    if (form.validated[field]?.hasError) form.validateWithPath(field)
  }
})

function validateUsername(value: string) {
  const trimmedValue = value.trim()
  if (trimmedValue === '')
    return t({
      en: 'Enter your username.',
      zh: '请输入用户名。'
    })
  if (/\s/.test(value))
    return t({
      en: 'Username cannot contain spaces.',
      zh: '用户名不能包含空格。'
    })
  return ''
}

function validatePassword(value: string) {
  if (value === '')
    return t({
      en: 'Enter your password.',
      zh: '请输入密码。'
    })
  return ''
}

function toggleShowPassword() {
  showPassword.value = !showPassword.value
}

function handleSubmit() {
  if (isSubmitDisabled.value) return
  emit('submit', { username: form.value.username.trim(), password: form.value.password })
}
</script>

<template>
  <div class="text-center">
    <h1 class="m-0 text-2xl">
      {{
        verify
          ? $t({ en: 'Verify with a password', zh: '使用密码验证' })
          : $t({ en: 'Sign in with a password', zh: '使用密码登录' })
      }}
    </h1>
    <p v-if="targetUsername" class="mt-2 text-text">@{{ targetUsername }}</p>
  </div>
  <UIForm :form="form" class="flex flex-col gap-4" @input="emit('edit')" @submit="handleSubmit">
    <UIFormItem v-if="!targetUsername" path="username" :label="$t({ en: 'Username', zh: '用户名' })">
      <UITextInput v-model:value="form.value.username" size="large" />
    </UIFormItem>
    <UIFormItem path="password" class="mt-0!" :label="$t({ en: 'Password', zh: '密码' })">
      <UITextInput v-model:value="form.value.password" size="large" :type="showPassword ? 'text' : 'password'">
        <template #suffix>
          <button
            type="button"
            data-ui-input-ignore-focus
            class="grid size-8 cursor-pointer place-items-center border-none bg-transparent p-0"
            :aria-label="
              showPassword ? $t({ en: 'Hide password', zh: '隐藏密码' }) : $t({ en: 'Show password', zh: '显示密码' })
            "
            @mousedown.prevent
            @click="toggleShowPassword"
          >
            <img :src="showPassword ? eyeOffIconUrl : eyeIconUrl" class="size-5" alt="" />
          </button>
        </template>
      </UITextInput>
    </UIFormItem>
    <slot name="feedback" />
    <AccountButton primary html-type="submit" class="mt-1" :disabled="isSubmitDisabled">
      <UIIcon v-if="isSubmitting" type="loading" class="shrink-0" :class="verify ? 'size-5' : 'size-6'" />
      {{ submitText }}
    </AccountButton>
  </UIForm>
</template>
