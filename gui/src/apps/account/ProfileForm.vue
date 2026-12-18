<script setup lang="ts">
import { computed, onScopeDispose, ref, watch } from 'vue'
import { getStringLengthInCodePoints } from '@/utils/utils'
import {
  checkUsername,
  type ActiveInteraction,
  type FieldErrors,
  type InteractionAction
} from '@/apis/account/interactions'
import { ApiException, ApiExceptionCode } from '@/apis/common/exception'
import { UIButton, UIFullWidthButton } from '@/components/ui'
import { previewAvatar, type ProfileDraft } from './profile'

const props = defineProps<{
  state: Extract<ActiveInteraction, { step: 'resolveIdentity' }>
  draft: ProfileDraft
  busy: boolean
}>()
const emit = defineEmits<{ submit: [input: InteractionAction]; reload: [] }>()

const { expanded, username, editedName, avatarSource } = props.draft
const displayName = computed({
  get: () => editedName.value ?? username.value,
  set: (value: string) => {
    editedName.value = value
  }
})
const providerAvatar = computed(() => previewAvatar(props.state.pendingIdentity.avatar))
const defaultAvatar = computed(() => previewAvatar(props.state.profileSuggestion.defaultAvatar))
const nameTooLong = computed(() => getStringLengthInCodePoints(displayName.value.trim()) > 100)
type FieldFeedback = Omit<FieldErrors, 'username'> & { username?: FieldErrors['username'] | 'available' | 'failed' }
const feedback = ref<FieldFeedback>({})
let check: AbortController | null = null

watch(
  () => props.state,
  (state) => {
    feedback.value = { ...state.fieldErrors }
  },
  { immediate: true }
)
watch(username, () => {
  delete feedback.value.username
})
watch(displayName, () => {
  delete feedback.value.displayName
})
watch(avatarSource, () => {
  delete feedback.value.avatarSource
})

function cancelCheck() {
  check?.abort()
}
watch([username, expanded, () => props.busy, () => props.state], cancelCheck, { flush: 'sync' })
onScopeDispose(cancelCheck)

async function checkAvailability(event: FocusEvent) {
  cancelCheck()
  if (event.relatedTarget instanceof HTMLButtonElement) return
  const value = username.value.trim()
  if (props.busy || value === '' || !props.state.actions.includes('checkUsername')) return
  check = new AbortController()
  const { signal } = check
  try {
    const result = await checkUsername(props.state, value, signal)
    if (signal.aborted) return
    if ('fieldErrors' in result) feedback.value.username = result.fieldErrors.username
    else feedback.value.username = result.available ? 'available' : 'unavailable'
  } catch (e) {
    if (signal.aborted) return
    if (
      e instanceof ApiException &&
      [ApiExceptionCode.errorConflict, ApiExceptionCode.errorForbidden, ApiExceptionCode.errorNotFound].includes(e.code)
    ) {
      emit('reload')
      return
    }
    feedback.value.username = 'failed'
  }
}

const canCreate = computed(
  () =>
    !props.busy &&
    props.state.actions.includes('createAccount') &&
    username.value.trim() !== '' &&
    displayName.value.trim() !== '' &&
    !nameTooLong.value &&
    (avatarSource.value === 'default' || providerAvatar.value != null)
)

function create() {
  if (!canCreate.value) return
  cancelCheck()
  emit('submit', {
    action: 'createAccount',
    username: username.value.trim(),
    displayName: displayName.value.trim(),
    avatarSource: avatarSource.value
  })
}
</script>

<template>
  <form v-if="expanded" class="flex flex-col gap-3" @submit.prevent="create">
    <label class="flex flex-col gap-1">
      {{ $t({ en: 'Username', zh: '用户名' }) }}
      <input
        v-model="username"
        required
        maxlength="100"
        autocomplete="username"
        autocapitalize="none"
        :disabled="busy"
        class="h-10 rounded-md border border-grey-500 bg-white px-3 text-lg focus:border-primary-600 focus:outline-none"
        :aria-invalid="feedback.username === 'invalid' || feedback.username === 'unavailable'"
        @blur="checkAvailability"
      />
      <span v-if="feedback.username === 'unavailable'" role="alert" class="text-sm text-red-600">{{
        $t({ en: 'This username is taken. Choose another one.', zh: '用户名已被占用，请换一个。' })
      }}</span>
      <span v-else-if="feedback.username === 'invalid'" role="alert" class="text-sm text-red-600">{{
        $t({
          en: 'Use letters A to Z, numbers, hyphens or underscores.',
          zh: '用户名只能包含英文字母、数字、连字符或下划线。'
        })
      }}</span>
      <span v-else-if="feedback.username === 'available'" role="status" class="text-sm text-green-600">{{
        $t({ en: 'Username available', zh: '用户名可用' })
      }}</span>
      <span v-else-if="feedback.username === 'failed'" role="status" class="text-sm text-grey-900">{{
        $t({ en: 'Could not check this username. You can still submit it.', zh: '暂时无法检查用户名，仍可提交。' })
      }}</span>
    </label>
    <label class="flex flex-col gap-1">
      {{ $t({ en: 'Display name', zh: '显示名' }) }}
      <input
        v-model="displayName"
        required
        :disabled="busy"
        :aria-invalid="nameTooLong || feedback.displayName != null"
        class="h-10 rounded-md border border-grey-500 bg-white px-3 text-lg focus:border-primary-600 focus:outline-none"
      />
      <span v-if="nameTooLong" role="alert" class="text-sm text-red-600">{{
        $t({ en: 'Use up to 100 characters for your display name.', zh: '显示名不能超过 100 个字符。' })
      }}</span>
      <span v-else-if="feedback.displayName != null" role="alert" class="text-sm text-red-600">{{
        $t({ en: 'Enter a valid display name.', zh: '请输入有效的显示名。' })
      }}</span>
    </label>

    <fieldset :disabled="busy" class="m-0 min-w-0 border-none p-0">
      <legend>{{ $t({ en: 'Avatar', zh: '头像' }) }}</legend>
      <div class="mt-1 flex flex-wrap items-center gap-4">
        <label v-if="providerAvatar != null" class="flex cursor-pointer items-center gap-2">
          <input v-model="avatarSource" type="radio" name="avatarSource" value="provider" class="accent-primary-600" />
          <img class="size-10 rounded-full" alt="" :src="providerAvatar" />
          {{ state.pendingIdentity.provider.displayName }}
        </label>
        <label class="flex cursor-pointer items-center gap-2">
          <input v-model="avatarSource" type="radio" name="avatarSource" value="default" class="accent-primary-600" />
          <img v-if="defaultAvatar != null" class="size-10 rounded-full" alt="" :src="defaultAvatar" />
          {{ $t({ en: 'Default', zh: '默认头像' }) }}
        </label>
        <UIButton
          v-if="state.actions.includes('retryAvatar')"
          type="white"
          :disabled="busy"
          @click="$emit('submit', { action: 'retryAvatar' })"
        >
          {{ $t({ en: 'Retry avatar', zh: '重新加载头像' }) }}
        </UIButton>
      </div>
      <p
        v-if="state.actions.includes('retryAvatar') && providerAvatar == null"
        class="mt-1 text-sm text-red-600"
        role="alert"
      >
        {{
          $t({
            en: 'Avatar unavailable. Try again or use the default avatar.',
            zh: '头像不可用，请重新加载或选择默认头像。'
          })
        }}
      </p>
      <p
        v-else-if="avatarSource === 'provider' && providerAvatar == null"
        class="mt-1 text-sm text-red-600"
        role="alert"
      >
        {{ $t({ en: 'Avatar unavailable. Select the default avatar.', zh: '头像不可用，请选择默认头像。' }) }}
      </p>
      <p v-else-if="feedback.avatarSource != null" class="mt-1 text-sm text-red-600" role="alert">
        {{
          $t({ en: 'Could not save this avatar. Try creating the account again.', zh: '无法保存头像，请重新提交。' })
        }}
      </p>
    </fieldset>

    <p v-if="state.currentAccount != null && username.trim() !== ''" class="m-0 text-grey-900">
      {{
        $t({
          en: `You will switch to the new account @${username.trim()}.`,
          zh: `创建后将切换到新账号 @${username.trim()}。`
        })
      }}
    </p>
    <UIFullWidthButton primary class="px-2!" html-type="submit" :disabled="!canCreate">
      {{ $t({ en: 'Create account and sign in', zh: '创建账号并登录' }) }}
    </UIFullWidthButton>
    <button
      type="button"
      class="link-boring cursor-pointer border-none bg-transparent"
      :disabled="busy"
      @click="expanded = false"
    >
      {{ $t({ en: 'Back to account options', zh: '返回账号选项' }) }}
    </button>
  </form>

  <template v-else>
    <UIFullWidthButton
      v-if="state.actions.includes('createAccount')"
      primary
      class="px-2!"
      :disabled="busy"
      @click="expanded = true"
    >
      {{ $t({ en: 'Create a new account', zh: '创建新账号' }) }}
    </UIFullWidthButton>
    <template v-if="state.actions.includes('linkAccount')">
      <UIFullWidthButton
        v-if="state.currentAccount != null"
        class="px-2!"
        :disabled="busy"
        @click="$emit('submit', { action: 'linkAccount', target: 'current' })"
      >
        {{ $t({ en: 'Link to current account', zh: '绑定到当前账号' }) }}
      </UIFullWidthButton>
      <UIFullWidthButton
        class="px-2!"
        :disabled="busy"
        @click="$emit('submit', { action: 'linkAccount', target: 'existing' })"
      >
        {{
          state.currentAccount != null
            ? $t({ en: 'Link to another account', zh: '绑定到其他账号' })
            : $t({ en: 'Link to an existing account', zh: '绑定到已有账号' })
        }}
      </UIFullWidthButton>
    </template>
  </template>
</template>
