<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import { useI18n } from '@/utils/i18n'
import { useInterval } from '@/utils/utils'
import type { InteractionAction } from '@/apis/account/interactions'
import { UIForm, UIFormItem, UIFullWidthButton, UIIconTextInput, useForm } from '@/components/ui'

import eyeIconUrl from './eye.svg'
import eyeOffIconUrl from './eye-off.svg'
import lockIconUrl from './lock.svg'
import userIconUrl from './user.svg'

const props = defineProps<{
  action: 'signInWithPassword' | 'proveWithPassword'
  fixedTarget: boolean
  busy: boolean
  retryAfter: number | null
}>()

const emit = defineEmits<{
  submit: [input: InteractionAction]
}>()

const { lang, t } = useI18n()
const showPassword = ref(false)
const passwordState = ref<'editing' | 'submitted' | 'cleared'>('editing')
const retrySecondsRemaining = ref(0)

// Other interaction actions also set busy without submitting this form.
watch(
  () => props.busy,
  (busy) => {
    if (!busy && passwordState.value === 'submitted') passwordState.value = 'cleared'
  }
)

function updateRetrySecondsRemaining() {
  retrySecondsRemaining.value =
    props.retryAfter == null ? 0 : Math.max(0, Math.ceil((props.retryAfter - Date.now()) / 1000))
}

watch(() => props.retryAfter, updateRetrySecondsRemaining, { immediate: true })

useInterval(updateRetrySecondsRemaining, () => (retrySecondsRemaining.value > 0 ? 1000 : null))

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
  const submitting = props.busy && passwordState.value === 'submitted'
  if (props.action === 'proveWithPassword') {
    return submitting ? t({ en: 'Verifying account…', zh: '验证中…' }) : t({ en: 'Verify account', zh: '验证账号' })
  }
  return submitting ? t({ en: 'Signing in…', zh: '登录中…' }) : t({ en: 'Sign in', zh: '登录' })
})

const form = useForm({
  username: ['', validateUsername],
  // A delayed blur must not flag a password cleared by submission as missing.
  password: ['', (value: string) => (passwordState.value === 'editing' ? validatePassword(value) : null)]
})

watch(lang, () => {
  if (form.validated.username?.hasError) void form.validateWithPath('username')
  if (form.validated.password?.hasError) void form.validateWithPath('password')
})

function validateUsername(value: string) {
  if (props.fixedTarget) return
  if (value.trim() === '') return t({ en: 'Please enter a username.', zh: '请输入用户名。' })
  if (/\s/.test(value)) return t({ en: 'Usernames cannot contain spaces.', zh: '用户名不能包含空格。' })
}

function validatePassword(value: string) {
  if (value === '') return t({ en: 'Please enter a password.', zh: '请输入密码。' })
  if (new TextEncoder().encode(value).length > 128) {
    return t({ en: 'This password is too long. Check your password.', zh: '密码过长，请检查输入的密码。' })
  }
}

const isSubmitDisabled = computed(
  () =>
    props.busy ||
    retrySecondsRemaining.value > 0 ||
    validateUsername(form.value.username) != null ||
    validatePassword(form.value.password) != null
)

function handleSubmit() {
  if (isSubmitDisabled.value) return
  const { username, password } = form.value
  passwordState.value = 'submitted'
  form.value.password = ''
  showPassword.value = false
  if (props.fixedTarget) {
    emit('submit', { action: 'proveWithPassword', password })
  } else {
    emit('submit', { action: props.action, username, password })
  }
}
</script>

<template>
  <UIForm :form="form" class="self-stretch flex flex-col items-center" @submit="handleSubmit">
    <UIFormItem v-if="!fixedTarget" path="username" class="w-full [&+&]:mt-4" aria-live="polite">
      <UIIconTextInput
        v-model="form.value.username"
        required
        autocomplete="username"
        autocapitalize="none"
        :disabled="busy"
        :placeholder="$t({ en: 'Username', zh: '用户名' })"
        :icon-url="userIconUrl"
      />
    </UIFormItem>

    <UIFormItem path="password" class="w-full [&+&]:mt-4" aria-live="polite">
      <UIIconTextInput
        v-model="form.value.password"
        required
        autocomplete="current-password"
        :disabled="busy"
        :type="showPassword ? 'text' : 'password'"
        :placeholder="$t({ en: 'Password', zh: '密码' })"
        :icon-url="lockIconUrl"
        :right-icon-url="showPassword ? eyeOffIconUrl : eyeIconUrl"
        :right-icon-title="
          showPassword ? $t({ en: 'Hide password', zh: '隐藏密码' }) : $t({ en: 'Show password', zh: '显示密码' })
        "
        @focus="passwordState = 'editing'"
        @update:model-value="passwordState = 'editing'"
        @right-icon-click="showPassword = !showPassword"
      />
    </UIFormItem>

    <UIFullWidthButton primary html-type="submit" class="mt-4 px-2!" :disabled="isSubmitDisabled">
      {{ submitText }}
    </UIFullWidthButton>
  </UIForm>
</template>
