<script setup lang="ts">
import { ref } from 'vue'

import type { PasswordSignInPayload } from '@/apis/account'
import { UIForm, UIFormItem, UIFullWidthButton, UIIconTextInput, useForm } from '@/components/ui'
import eyeIconUrl from '@/components/account/sign-in/password-section/eye.svg'
import eyeOffIconUrl from '@/components/account/sign-in/password-section/eye-off.svg'
import lockIconUrl from '@/components/account/sign-in/password-section/lock.svg'
import userIconUrl from '@/components/account/sign-in/password-section/user.svg'

import PrototypeStep from './PrototypeStep.vue'

withDefaults(defineProps<{ title: string; verify?: boolean }>(), { verify: false })
const emit = defineEmits<{ submit: [payload: PasswordSignInPayload] }>()
const showPassword = ref(false)
const form = useForm({
  username: ['', (value) => (value.trim() === '' ? '请输入用户名。' : /\s/.test(value) ? '用户名不能包含空格。' : '')],
  password: ['', (value) => (value === '' ? '请输入密码。' : '')]
})
</script>

<template>
  <UIForm
    :form="form"
    class="flex min-h-0 flex-1 flex-col"
    @submit="emit('submit', { username: form.value.username.trim(), password: form.value.password })"
  >
    <PrototypeStep>
      <h2 class="m-0 shrink-0 text-2xl font-semibold text-title">{{ title }}</h2>
      <slot></slot>
      <div class="mt-2 shrink-0">
        <UIFormItem path="username">
          <UIIconTextInput v-model="form.value.username" placeholder="用户名" :icon-url="userIconUrl" />
        </UIFormItem>
        <UIFormItem path="password" class="mt-4!">
          <UIIconTextInput
            v-model="form.value.password"
            :type="showPassword ? 'text' : 'password'"
            placeholder="密码"
            :icon-url="lockIconUrl"
            :right-icon-url="showPassword ? eyeOffIconUrl : eyeIconUrl"
            @right-icon-click="showPassword = !showPassword"
          />
        </UIFormItem>
      </div>
      <template #actions>
        <UIFullWidthButton primary html-type="submit">{{ verify ? '验证账号' : '立即登录' }}</UIFullWidthButton>
      </template>
    </PrototypeStep>
  </UIForm>
</template>
