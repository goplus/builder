<script setup lang="ts">
import { spacingTextZh } from '@/utils/utils'
import { UIButton, UIIcon } from '@/components/ui'
import AccountButton from '@/components/account/AccountButton.vue'
import AccountProfile from '@/components/account/AccountProfile.vue'
import AccountAvatar from '@/components/account/sign-in/AccountAvatar.vue'

type Account = { username: string; displayName: string; avatar: string }
const props = defineProps<{
  page: 'choose' | 'create' | 'link' | 'switch'
  en: boolean
  signedIn: boolean
  verifiedWith: string
  account: Account
  accounts: Account[]
  candidate: Account
  target?: Account
  pending: { nickname: string | null; avatar: string | null }
  provider: string
  icon: string
}>()
const emit = defineEmits<{
  bindCurrent: []
  verify: []
  register: []
  create: [username: string, displayName: string, custom: boolean]
  link: []
  skipLink: []
  keep: []
  switchAccount: []
}>()
const t = (zh: string, en: string) => (props.en ? en : zh)
</script>
<template>
  <template v-if="page === 'choose' || page === 'create'">
    <div v-if="page === 'choose'" class="flex flex-col gap-3">
      <AccountButton v-if="signedIn" primary @click="emit('bindCurrent')">
        {{ t('使用当前账号', 'Use current account') }} @{{ account.username }}
      </AccountButton>
      <UIButton
        type="neutral"
        size="large"
        class="h-auto w-full gap-3 px-3 py-4 text-left tablet:gap-4 tablet:px-5"
        @click="emit('verify')"
      >
        <span class="grid size-9 shrink-0 place-items-center rounded-full bg-grey-100 text-primary-700 tablet:size-10">
          <UIIcon type="gamepad" class="size-6" />
        </span>
        <span class="min-w-0 flex-1 text-xl text-title">
          {{
            signedIn
              ? t('使用其他账号', 'Use another account')
              : t('用原来的账号登录', 'Sign in to my existing account')
          }}
          <small class="mt-1 block text-sm text-balance text-text">{{
            t('以前的作品还在原来的账号里。', 'Your projects are in your original account.')
          }}</small>
        </span>
        <UIIcon type="arrowRightSmall" class="shrink-0" />
      </UIButton>
      <UIButton
        type="neutral"
        size="large"
        class="h-auto w-full gap-3 px-3 py-4 text-left tablet:gap-4 tablet:px-5"
        @click="emit('register')"
      >
        <span class="grid size-9 shrink-0 place-items-center rounded-full bg-grey-100 text-primary-700 tablet:size-10">
          <UIIcon type="plus" class="size-6" />
        </span>
        <span class="min-w-0 flex-1 text-xl text-title">
          {{ t('创建新账号', 'Create a new account') }}
          <small class="mt-1 block text-sm text-balance text-text">{{
            t('新账号里没有以前的作品。', 'Your old projects won’t appear here.')
          }}</small>
        </span>
        <UIIcon type="arrowRightSmall" class="shrink-0" />
      </UIButton>
    </div>
    <p v-else-if="signedIn" class="text-center text-balance">
      {{
        t(
          '创建后将退出 @' + account.username + '，再确认是否登录新账号。',
          'You’ll sign out of @' + account.username + ' and choose whether to sign in to the new account.'
        )
      }}
    </p>
    <KeepAlive>
      <AccountProfile
        v-if="page === 'create'"
        :provider="provider"
        :en="en"
        :suggested-username="pending.nickname ? 'rowan' : 'builder_207'"
        :suggested-name="pending.nickname"
        :avatar-url="pending.avatar"
        :username-taken="(value) => accounts.some((a) => a.username.toLowerCase() === value)"
        @create="(...args) => emit('create', ...args)"
      />
    </KeepAlive>
  </template>
  <template v-else-if="page === 'link' && target">
    <div class="flex flex-col gap-3 rounded-md bg-grey-300 p-4">
      <div class="flex items-center gap-3">
        <img :src="pending.avatar || icon" class="size-10 shrink-0 rounded-full object-contain" alt="" />
        <div class="min-w-0">
          <p>{{ provider }}</p>
          <span v-if="pending.nickname" class="text-xl">{{ pending.nickname }}</span>
        </div>
      </div>
      <div class="flex items-center gap-3 border-t border-grey-500 pt-3">
        <AccountAvatar :src="target.avatar" class="size-10" />
        <div class="min-w-0">
          <p>XBuilder</p>
          {{ target.displayName }} @{{ target.username }}
        </div>
      </div>
    </div>
    <p class="text-center text-balance">
      {{
        t(
          spacingTextZh('添加后，用' + provider + '也能打开') + ' ' + target.displayName + ' 的作品。',
          'After linking, you can also use ' + provider + ' to open ' + target.displayName + '’s projects.'
        )
      }}
      <span v-if="signedIn && account.username !== target.username" class="block">
        {{
          t('继续后将退出 @' + account.username + '。', 'Continuing will sign you out of @' + account.username + '.')
        }}
      </span>
    </p>
    <div class="flex flex-col gap-3">
      <AccountButton v-if="verifiedWith" primary @click="emit('skipLink')">{{
        verifiedWith === 'password'
          ? t('用密码继续', 'Use my password this time')
          : t(spacingTextZh('用' + verifiedWith + '继续'), 'Use ' + verifiedWith + ' this time')
      }}</AccountButton>
      <AccountButton :primary="!verifiedWith" @click="emit('link')">{{
        t(spacingTextZh('确认添加' + provider), 'Link ' + provider)
      }}</AccountButton>
    </div>
  </template>
  <template v-else-if="page === 'switch'">
    <p class="text-center text-balance">
      {{ t('切换后将退出 @' + account.username + '。', 'Switching will sign you out of @' + account.username + '.') }}
    </p>
    <div class="flex flex-col gap-3">
      <UIButton
        v-for="(user, i) in [candidate, account]"
        :key="user.username"
        type="white"
        size="large"
        class="h-auto w-full gap-3 border-grey-500 px-3 py-4 text-left tablet:gap-4 tablet:px-5"
        @click="i === 0 ? emit('switchAccount') : emit('keep')"
      >
        <AccountAvatar :src="user.avatar" class="size-10" />
        <span class="min-w-0 flex-1 text-xl text-title">
          {{ i === 0 ? t('切换到', 'Switch to') : t('继续使用', 'Keep using') }} {{ user.displayName }}
          <small class="mt-1 flex flex-wrap items-center gap-2 text-sm text-text">
            <span class="min-w-0 wrap-anywhere">@{{ user.username }}</span>
            <span v-if="i === 0">· {{ provider }}</span>
            <span v-else class="rounded-sm bg-primary-100 px-1.5 text-primary-700">{{
              t('当前账号', 'Current account')
            }}</span>
          </small>
        </span>
        <UIIcon type="arrowRightSmall" class="shrink-0" />
      </UIButton>
    </div>
  </template>
</template>
<style scoped>
p {
  margin-bottom: 0;
  color: var(--ui-color-text);
}
</style>
