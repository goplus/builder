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
  managing?: boolean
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
          {{ signedIn ? t('使用其他账号', 'Use another account') : t('继续以前的作品', 'Continue my projects') }}
          <small class="mt-1 block text-sm text-balance text-text">{{
            t('用原来的账号登录。', 'Sign in to your existing account.')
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
          '创建后将退出 @' + account.username + '，登录新账号。',
          'You’ll sign out of @' + account.username + ' and into the new account.'
        )
      }}
    </p>
    <KeepAlive>
      <AccountProfile
        v-if="page === 'create'"
        :provider="provider"
        :icon="icon"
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
    <p v-if="signedIn && account.username !== target.username" class="text-center text-balance">
      {{
        t(
          '确认后将退出 @' + account.username + '，登录 @' + target.username + '。',
          'You’ll switch from @' + account.username + ' to @' + target.username + ' after linking.'
        )
      }}
    </p>
    <p v-else class="text-center text-balance">
      {{
        t(
          managing ? spacingTextZh('用' + provider + '登录也能看到以前的作品。') : '取消登录不会移除已添加的登录方式。',
          managing
            ? 'You’ll see the same projects with either sign-in method.'
            : 'This method stays linked even if you cancel sign-in next.'
        )
      }}
    </p>
    <AccountButton primary @click="emit('link')">{{
      t(spacingTextZh('确认添加' + provider), 'Link ' + provider)
    }}</AccountButton>
  </template>
  <template v-else-if="page === 'switch'">
    <div
      v-for="(user, i) in [account, candidate]"
      :key="user.username"
      class="flex min-w-0 items-center gap-3 rounded-md bg-grey-300 p-4"
    >
      <AccountAvatar :src="user.avatar" class="size-10" />
      <div class="min-w-0">
        <p>
          {{
            i === 0
              ? t('当前账号', 'Current account')
              : t(spacingTextZh('刚刚通过' + provider + '验证'), 'Verified with ' + provider)
          }}
        </p>
        {{ user.displayName }} @{{ user.username }}
      </div>
    </div>
    <p class="text-center text-balance">
      {{
        t(
          '切换账号后，将退出 @' + account.username + '。',
          'Switching accounts will sign you out of @' + account.username + '.'
        )
      }}
    </p>
    <div class="flex flex-col gap-5">
      <AccountButton primary @click="emit('keep')"
        >{{ t('继续使用', 'Continue as') }} @{{ account.username }}</AccountButton
      >
      <AccountButton @click="emit('switchAccount')"
        >{{ t('切换到', 'Switch to') }} @{{ candidate.username }}</AccountButton
      >
    </div>
  </template>
</template>
<style scoped>
p {
  margin-bottom: 0;
  color: var(--ui-color-text);
}
</style>
