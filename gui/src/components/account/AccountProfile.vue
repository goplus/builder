<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import { userDisplayNameMaxLength, usernameMaxLength } from '@/apis/user'
import { UIButton, UIForm, UIFormItem, UIRadio, UIRadioGroup, UITextInput, useForm } from '@/components/ui'
import defaultAvatar from '@/components/account/sign-in/password-section/user.svg'

const props = defineProps<{
  en: boolean
  provider: string
  icon: string
  suggestedUsername: string
  suggestedName: string | null
  avatarUrl: string | null
  usernameTaken: (value: string) => boolean
}>()
const emit = defineEmits<{ create: [username: string, name: string, custom: boolean] }>()

function checkUsername(input: string) {
  const value = input.trim()
  if (!value) return props.en ? 'Enter a username.' : '请输入用户名。'
  if (!/^[\w-]+$/.test(value)) {
    return props.en ? 'Use letters A–Z, numbers, hyphens or underscores.' : '请使用英文字母、数字、连字符或下划线。'
  }
  if (value.length > usernameMaxLength) {
    return props.en ? `Use up to ${usernameMaxLength} characters.` : `用户名不能超过 ${usernameMaxLength} 个字符。`
  }
  if (props.usernameTaken(value.toLowerCase())) {
    return props.en ? 'This username is taken. Try another.' : '用户名已被占用，请换一个。'
  }
  return null
}

function checkName(input: string) {
  const value = input.trim()
  if (!value) return props.en ? 'Enter a display name.' : '请输入昵称。'
  if (value.length > userDisplayNameMaxLength) {
    return props.en
      ? `Use up to ${userDisplayNameMaxLength} characters.`
      : `昵称不能超过 ${userDisplayNameMaxLength} 个字符。`
  }
  return null
}

// The server suggests a display name from the provider's name or handle, when available.
const name = props.suggestedName?.trim() ?? ''
let followUsername = checkName(name) != null
const form = useForm({
  username: [props.suggestedUsername, checkUsername],
  name: [followUsername ? props.suggestedUsername : name, checkName]
})

function updateUsername(value: string) {
  form.value.username = value
  if (followUsername) form.value.name = value.trim()
}

function updateName(value: string) {
  followUsername = false
  form.value.name = value
}

watch(
  () => props.en,
  () => {
    if (form.validated.username?.hasError) void form.validateWithPath('username')
    if (form.validated.name?.hasError) void form.validateWithPath('name')
  }
)

// Load only the preview served by Account Web, never a provider's original URL.
const previewUrl = computed(() => {
  if (!props.avatarUrl) return null
  try {
    const url = new URL(props.avatarUrl, window.location.href)
    return url.origin === window.location.origin ? url.href : null
  } catch {
    return null
  }
})
const avatar = ref<string | null>(null)
const preview = ref<'loading' | 'ready' | 'failed'>('loading')
const waitingForAvatar = computed(() => avatar.value === 'provider' && preview.value !== 'ready')

watch(
  previewUrl,
  (url) => {
    preview.value = 'loading'
    avatar.value = url ? 'provider' : 'default'
  },
  { immediate: true }
)

function previewFailed() {
  preview.value = 'failed'
  avatar.value = 'default'
}

function create() {
  if (waitingForAvatar.value) return
  emit('create', form.value.username.trim(), form.value.name.trim(), avatar.value === 'provider')
}
</script>

<template>
  <UIForm :form="form" class="flex flex-col gap-4 text-base text-title" @submit="create">
    <p class="flex items-center gap-2 text-text">
      <img v-if="icon" class="size-5 shrink-0" :src="icon" alt="" />
      <span class="wrap-anywhere">{{
        en ? `You can sign in with ${provider}.` : `创建后可用 ${provider} 登录。`
      }}</span>
    </p>
    <UIFormItem v-if="previewUrl && preview !== 'failed'" :label="en ? 'Profile picture' : '头像'">
      <UIRadioGroup v-model:value="avatar" class="flex-wrap gap-x-5 gap-y-2">
        <UIRadio value="provider" class="max-w-full wrap-anywhere">
          <span class="flex items-center gap-2">
            <img
              :key="previewUrl"
              :src="previewUrl"
              class="size-10 shrink-0 rounded-full bg-grey-300 object-cover"
              alt=""
              @load="preview = 'ready'"
              @error="previewFailed"
            />
            {{ provider }}
          </span>
        </UIRadio>
        <UIRadio value="default">
          <span class="flex items-center gap-2">
            <img :src="defaultAvatar" class="size-10 rounded-full bg-grey-300 p-2" alt="" />
            {{ en ? 'Default' : '默认头像' }}
          </span>
        </UIRadio>
      </UIRadioGroup>
    </UIFormItem>
    <div v-else class="flex items-center gap-2 text-text">
      <img :src="defaultAvatar" class="size-10 shrink-0 rounded-full bg-grey-300 p-2" alt="" />
      <template v-if="preview === 'failed'">
        <span role="status">{{
          en ? 'Preview failed. Using the default picture.' : '头像预览失败，已使用默认头像。'
        }}</span>
        <UIButton type="white" size="small" class="shrink-0" @click="preview = 'loading'">{{
          en ? 'Retry' : '重试'
        }}</UIButton>
      </template>
      <span v-else>{{ en ? 'Default profile picture' : '默认头像' }}</span>
    </div>
    <UIFormItem path="username" :label="en ? 'Username' : '用户名'" class="mt-0!">
      <UITextInput
        :value="form.value.username"
        :maxlength="usernameMaxLength"
        size="large"
        @update:value="updateUsername"
      >
        <template #prefix>@</template>
      </UITextInput>
    </UIFormItem>
    <UIFormItem path="name" :label="en ? 'Display name' : '昵称'" class="mt-0!">
      <UITextInput
        :value="form.value.name"
        :maxlength="userDisplayNameMaxLength"
        size="large"
        @update:value="updateName"
      />
    </UIFormItem>
    <UIButton
      class="mt-2 w-full"
      type="primary"
      size="large"
      html-type="submit"
      :disabled="waitingForAvatar || !form.value.username.trim() || !form.value.name.trim()"
    >
      {{ en ? 'Create account and sign in' : '创建账号并登录' }}
    </UIButton>
  </UIForm>
</template>
