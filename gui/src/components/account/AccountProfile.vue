<script setup lang="ts">
import AccountButtonGroup from './AccountButtonGroup.vue'
import { computed, onMounted, ref, watch } from 'vue'

import AccountButton from '@/components/account/AccountButton.vue'
import { userDisplayNameMaxLength, usernameMaxLength } from '@/apis/user'
import { UIButton, UIForm, UIFormItem, UIRadio, UIRadioGroup, UITextInput, useForm } from '@/components/ui'
import AccountAvatar from '@/components/account/sign-in/AccountAvatar.vue'

const props = defineProps<{
  en: boolean
  provider: string
  suggestedUsername: string
  suggestedName: string | null
  avatarUrl: string | null
  initialProfile?: { username?: string; name?: string; useDefault?: boolean; available?: boolean; expired?: boolean }
  initialPreviewFailed?: boolean
  usernameTaken: (value: string) => boolean
}>()
const emit = defineEmits<{ create: [username: string, name: string, custom: boolean] }>()

function checkUsername(input: string) {
  const value = input.trim()
  if (!value) return props.en ? 'Enter a username.' : '请输入用户名。'
  if (!/^[\w-]+$/.test(value)) {
    return props.en
      ? 'Use only English letters, numbers, underscores and hyphens.'
      : '用户名只能用英文字母、数字、下划线和短横线。'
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
  username: [props.initialProfile?.username ?? props.suggestedUsername, checkUsername],
  name: [
    props.initialProfile?.name ?? (followUsername ? props.initialProfile?.username ?? props.suggestedUsername : name),
    checkName
  ]
})

const suggestion = computed(() => {
  const value = form.value.username.trim().toLowerCase()
  if (!form.validated.username?.hasError || !props.usernameTaken(value)) return null
  const base = value.slice(0, usernameMaxLength - 6)
  for (let i = 1; i <= 100; i++) {
    const candidate = base + '_' + i
    if (!checkUsername(candidate)) return candidate
  }
  return null
})

function updateUsername(value: string) {
  form.value.username = value
  if (followUsername) form.value.name = value.trim()
  if (form.validated.username?.hasError) void form.validateWithPath('username')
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

if (props.initialProfile?.useDefault) avatar.value = 'default'
if (props.initialPreviewFailed || props.initialProfile?.expired) previewFailed()
onMounted(() => {
  if (checkName(form.value.name)) void form.validateWithPath('name')
  if (checkUsername(form.value.username) != null) void form.validateWithPath('username')
})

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
  <UIForm :form="form" class="flex flex-col gap-6 text-base text-title" @submit="create">
    <UIFormItem v-if="previewUrl && preview !== 'failed'" :label="en ? 'Profile picture' : '头像'">
      <UIRadioGroup v-model:value="avatar" class="flex-wrap gap-x-3 gap-y-2 tablet:gap-x-5">
        <UIRadio value="provider" class="max-w-full wrap-anywhere">
          <span class="flex items-center gap-1 tablet:gap-2">
            <img
              :key="previewUrl"
              :src="previewUrl"
              class="size-8 shrink-0 tablet:size-10 rounded-full bg-grey-300 object-cover"
              alt=""
              @load="preview = 'ready'"
              @error="previewFailed"
            />
            {{ provider }}
          </span>
        </UIRadio>
        <UIRadio value="default">
          <span class="flex items-center gap-1 tablet:gap-2">
            <AccountAvatar class="size-8 tablet:size-10" />
            {{ en ? 'Default' : '默认' }}
          </span>
        </UIRadio>
      </UIRadioGroup>
    </UIFormItem>
    <div v-else class="flex items-center gap-2 text-text">
      <AccountAvatar class="size-8 tablet:size-10" />
      <template v-if="preview === 'failed'">
        <span role="status">{{
          initialProfile?.expired
            ? en
              ? 'Picture expired. Retry or use the default.'
              : '头像已失效，请重试或使用默认头像。'
            : en
              ? 'Preview failed. Using the default picture.'
              : '头像预览失败，已使用默认头像。'
        }}</span>
        <UIButton type="neutral" size="small" class="shrink-0" @click="preview = 'loading'">{{
          en ? 'Retry' : '重试'
        }}</UIButton>
      </template>
      <span v-else>{{ en ? 'Default profile picture' : '默认头像' }}</span>
    </div>
    <UIFormItem path="name" :label="en ? 'Name on your projects' : '作品上的昵称'" class="mt-0!">
      <UITextInput
        :value="form.value.name"
        :maxlength="userDisplayNameMaxLength"
        size="large"
        @update:value="updateName"
      />
    </UIFormItem>
    <UIFormItem path="username" :label="en ? 'Username' : '用户名'" class="mt-0!">
      <UITextInput
        :value="form.value.username"
        :maxlength="usernameMaxLength"
        size="large"
        @update:value="updateUsername"
      >
        <template #prefix>@</template>
      </UITextInput>
      <template #tip>
        <button
          v-if="suggestion"
          type="button"
          class="link-boring min-h-8 cursor-pointer border-none bg-transparent p-0 text-xl wrap-anywhere underline underline-offset-4 not-hover:not-active:text-primary-700"
          @click="updateUsername(suggestion)"
        >
          {{ en ? 'Use @' : '使用 @' }}{{ suggestion }}
        </button>
        <span v-else-if="initialProfile?.available && form.value.username === initialProfile.username" role="status">{{
          en ? 'Username available.' : '用户名可用。'
        }}</span>
        <span v-else-if="!form.validated.username?.hasError">{{
          en ? 'Use this name to sign in with a password.' : '用密码登录时需要这个用户名。'
        }}</span>
      </template>
    </UIFormItem>
    <AccountButtonGroup>
      <AccountButton
        primary
        html-type="submit"
        :disabled="waitingForAvatar || !!checkUsername(form.value.username) || !!checkName(form.value.name)"
      >
        {{ en ? 'Create account and sign in' : '创建账号并登录' }}
      </AccountButton>
      <slot name="cancel" />
    </AccountButtonGroup>
  </UIForm>
</template>
