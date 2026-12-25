<script setup lang="ts">
import { spacingTextZh } from '@/utils/utils'
import AccountButton from '@/components/account/AccountButton.vue'
import AccountProfile from '@/components/account/AccountProfile.vue'
import AccountMethodIdentity from '@/components/account/AccountMethodIdentity.vue'
import type { AccountMethod } from '@/components/account/account-method'
import AccountSection from '@/components/account/AccountSection.vue'
import AccountSummary from '@/components/account/AccountSummary.vue'

type Account = { id: string; username: string; displayName: string; avatar: string }
const props = defineProps<{
  page: 'targetChoice' | 'choose' | 'create' | 'link' | 'switch'
  en: boolean
  appName: string
  signedIn: boolean
  managing: boolean
  verifiedWith: string
  account: Account
  accounts: Account[]
  candidate: Account
  target?: Account
  pending: AccountMethod
  provider: string
  providerIcon?: string
  profileState: string
}>()
const emit = defineEmits<{
  bindCurrent: []
  chooseTarget: []
  verify: []
  register: []
  create: [username: string, displayName: string, custom: boolean]
  link: []
  skipLink: []
  cancel: []
  switchAccount: []
}>()
const t = (zh: string, en: string) => (props.en ? en : zh)
const profiles: Record<string, NonNullable<InstanceType<typeof AccountProfile>['$props']['initialProfile']>> = {
  'H05-09': { expired: true },
  'H05-10': { username: 'a!' },
  'H05-11': { name: '' },
  'H05-12': { useDefault: true },
  'H05-13': { name: 'Rowan'.repeat(16) },
  'H05-15': { username: 'rowan_t', available: true },
  'H05-17': { username: 'rowan_t' },
  'H05-18': { username: '' },
  'H05-19': { name: 'Rowan'.repeat(21) }
}
</script>
<template>
  <template v-if="page === 'choose' || page === 'create'">
    <AccountSection v-if="page === 'choose'" :title="t('未绑定的第三方账号', 'Unlinked third-party account')">
      <AccountMethodIdentity :method="pending" :en="en" pending />
    </AccountSection>
    <div v-if="page === 'choose'" class="flex flex-col gap-3">
      <AccountButton primary @click="emit('register')">
        {{ t('创建新账号', 'Create a new account') }}
      </AccountButton>
      <AccountButton @click="emit('chooseTarget')">
        {{ t('绑定到已有账号', 'Link to an existing account') }}
      </AccountButton>
      <AccountButton @click="emit('cancel')">{{ t('取消登录', 'Cancel sign-in') }}</AccountButton>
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
        :suggested-username="
          profileState === 'taken' ? 'lin_jia' : pending.nickname === 'Rowan' ? 'rowan' : 'builder_207'
        "
        :initial-profile="profiles[profileState]"
        :initial-preview-failed="profileState === 'avatarFailed'"
        :suggested-name="pending.nickname"
        :avatar-url="pending.avatar"
        :username-taken="
          (value) =>
            (profileState === 'H05-07' && value === 'rowan') || accounts.some((a) => a.username.toLowerCase() === value)
        "
        @create="(...args) => emit('create', ...args)"
      />
    </KeepAlive>
    <AccountButton v-if="page === 'create'" class="-mt-3" @click="emit('cancel')">
      {{ t('取消登录', 'Cancel sign-in') }}
    </AccountButton>
  </template>
  <template v-else-if="page === 'targetChoice'">
    <AccountSection :title="t('当前 XBuilder 账号', 'Current XBuilder Account')">
      <AccountSummary
        :name="account.displayName"
        :username="account.username"
        :user-id="account.id"
        :avatar-url="account.avatar"
      />
    </AccountSection>
    <AccountSection :title="t('待绑定的第三方账号', 'Third-party account to link')">
      <AccountMethodIdentity :method="pending" :en="en" pending />
    </AccountSection>
    <p class="text-center text-balance">
      {{
        t(
          spacingTextZh('绑定后，你可以使用这个' + provider + '账号登录 ' + appName + '。'),
          'Once linked, you can sign in to ' + appName + ' with this ' + provider + ' account.'
        )
      }}
    </p>
    <div class="flex flex-col gap-3">
      <AccountButton primary @click="emit('bindCurrent')">{{
        t('绑定到当前账号', 'Link to current account')
      }}</AccountButton>
      <AccountButton @click="emit('verify')">{{ t('绑定到其他账号', 'Link to another account') }}</AccountButton>
      <AccountButton @click="emit('cancel')">{{ t('取消登录', 'Cancel sign-in') }}</AccountButton>
    </div>
  </template>
  <template v-else-if="page === 'link' && target">
    <div class="flex flex-col gap-6 text-left text-text">
      <AccountSection
        :title="
          signedIn && account.username !== target.username
            ? t('要切换到的 XBuilder 账号', 'XBuilder Account to switch to')
            : signedIn
              ? t('当前 XBuilder 账号', 'Current XBuilder Account')
              : t('目标 XBuilder 账号', 'Target XBuilder Account')
        "
      >
        <AccountSummary
          :name="target.displayName"
          :username="target.username"
          :user-id="target.id"
          :avatar-url="target.avatar"
        />
      </AccountSection>
      <AccountSection :title="t('待绑定的第三方账号', 'Third-party account to link')">
        <AccountMethodIdentity :method="pending" :en="en" pending />
      </AccountSection>
    </div>
    <p class="text-center text-balance">
      {{
        t(
          spacingTextZh('绑定后，用' + provider + '也能打开') + ' ' + target.displayName + ' 的作品。',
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
      <AccountButton v-if="profileState === 'resume' && verifiedWith" primary @click="emit('skipLink')">{{
        verifiedWith === 'password'
          ? t('用密码继续', 'Use my password this time')
          : t(spacingTextZh('用' + verifiedWith + '继续'), 'Use ' + verifiedWith + ' this time')
      }}</AccountButton>
      <AccountButton
        v-if="profileState === 'H08-08' || profileState === 'proofExpired'"
        primary
        @click="emit('verify')"
        >{{ t('重新验证', 'Verify again') }}</AccountButton
      >
      <AccountButton v-else-if="!managing && profileState !== 'resume'" primary @click="emit('link')">
        {{
          signedIn && account.username !== target.username
            ? t('绑定并切换账号', 'Link and switch accounts')
            : t('绑定并登录', 'Link and sign in')
        }}
      </AccountButton>
      <AccountButton v-else :primary="!verifiedWith" @click="emit('link')">{{
        t(spacingTextZh('确认绑定' + provider), 'Link ' + provider)
      }}</AccountButton>
      <AccountButton v-if="managing" @click="emit('cancel')">{{ t('取消绑定', 'Cancel linking') }}</AccountButton>
      <AccountButton v-else-if="profileState !== 'resume'" @click="emit('cancel')">{{
        t('取消登录', 'Cancel sign-in')
      }}</AccountButton>
    </div>
  </template>
  <template v-else-if="page === 'switch'">
    <div class="flex flex-col gap-3">
      <p class="flex flex-wrap items-center gap-x-1">
        <span>{{ t('刚刚通过', 'Account verified with') }}</span>
        <span class="inline-flex items-center gap-1"
          >{{ provider }}<img v-if="providerIcon" :src="providerIcon" class="size-4" alt=""
        /></span>
        <span v-if="!en">验证的账号</span>
      </p>
      <AccountSummary
        :user-id="candidate.id"
        :name="candidate.displayName"
        :username="candidate.username"
        :avatar-url="candidate.avatar"
      />
    </div>
    <div class="flex flex-col gap-3">
      <p>{{ t('切换后，此浏览器将退出以下账号', 'Switching will sign you out of this account in this browser') }}</p>
      <AccountSummary
        :user-id="account.id"
        :name="account.displayName"
        :username="account.username"
        :avatar-url="account.avatar"
      />
    </div>
    <div class="flex flex-col gap-3">
      <AccountButton primary @click="emit('switchAccount')">
        {{ t('切换到', 'Switch to') }} @{{ candidate.username }}
      </AccountButton>
      <AccountButton @click="emit('cancel')">{{ t('取消登录', 'Cancel sign-in') }}</AccountButton>
    </div>
  </template>
</template>
<style scoped>
p {
  margin-bottom: 0;
  color: var(--ui-color-text);
}
</style>
