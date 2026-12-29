<script setup lang="ts">
import { computed } from 'vue'
import { UIIcon } from '@/components/ui'
import AccountAlert from '@/components/account/AccountAlert.vue'
import AccountNavButton from '@/components/account/sign-in/AccountNavButton.vue'
import userIcon from '@/components/account/sign-in/password-section/user.svg'
import AccountButtonGroup from '@/components/account/AccountButtonGroup.vue'
import { spacingTextZh } from '@/utils/utils'
import AccountVerificationAccounts from './AccountVerificationAccounts.vue'
import AccountChoiceButton from './AccountChoiceButton.vue'
import AccountButton from '@/components/account/AccountButton.vue'
import AccountProfile from '@/components/account/AccountProfile.vue'
import type { AccountMethod } from '@/components/account/account-method'
import AccountMethodIdentity from '@/components/account/AccountMethodIdentity.vue'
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
  changeMethod: []
}>()
const t = (zh: string, en: string) => (props.en ? en : zh)
const bindingAccount = computed(() =>
  props.page === 'targetChoice' ? props.account : props.page === 'link' ? props.target : undefined
)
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
    <AccountMethodIdentity v-if="page === 'choose'" :method="pending" :en="en" summary pending />
    <AccountButtonGroup v-if="page === 'choose'">
      <AccountChoiceButton @click="emit('register')">
        <template #icon><UIIcon type="plus" class="size-6 text-text" aria-hidden="true" /></template>
        {{ t('第一次使用，创建账号', 'I’m new. Create an account') }}
        <template #detail>
          {{
            appName === 'XBuilder'
              ? t('开始创作你的第一个游戏', 'Start making your first game')
              : t('开始创作你的第一个作品', 'Start your first project')
          }}
        </template>
      </AccountChoiceButton>
      <AccountChoiceButton @click="emit('chooseTarget')">
        <template #icon
          ><span
            aria-hidden="true"
            class="size-6 text-text bg-current mask-contain mask-center mask-no-repeat"
            :style="{ maskImage: `url(&quot;${userIcon}&quot;)` }"
        /></template>
        {{ t('以前用过，使用已有账号', 'Use my existing account') }}
        <template #detail>{{ t('继续创作以前的作品', 'Keep working on my projects') }}</template>
      </AccountChoiceButton>
      <AccountButton @click="emit('changeMethod')">{{
        t('改用其他登录方式', 'Use another sign-in method')
      }}</AccountButton>
      <AccountNavButton hide-arrow @click="emit('cancel')">{{ t('取消登录', 'Cancel sign-in') }}</AccountNavButton>
    </AccountButtonGroup>
    <AccountAlert v-else-if="signedIn" type="info">
      {{
        t(
          '创建后将退出 @' + account.username + '，再确认是否登录新账号。',
          'You’ll sign out of @' + account.username + ' and choose whether to sign in to the new account.'
        )
      }}
    </AccountAlert>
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
  </template>
  <AccountVerificationAccounts
    v-if="bindingAccount"
    :target="bindingAccount"
    :current="signedIn || page === 'targetChoice'"
    :switching="signedIn && account.username !== bindingAccount.username"
    :pending="pending"
    :en="en"
  />
  <template v-if="page === 'targetChoice'">
    <AccountButtonGroup>
      <AccountButton primary @click="emit('bindCurrent')">{{
        t(spacingTextZh('绑定到' + account.displayName + '的账号'), 'Link to ' + account.displayName + '’s account')
      }}</AccountButton>
    </AccountButtonGroup>
  </template>
  <template v-else-if="page === 'link' && target">
    <AccountAlert v-if="signedIn && account.username !== target.username" type="info">
      {{ t('继续后将退出 @' + account.username + '。', 'Continuing will sign you out of @' + account.username + '.') }}
    </AccountAlert>
    <AccountButtonGroup>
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
    </AccountButtonGroup>
  </template>
  <template v-else-if="page === 'switch'">
    <AccountSummary
      inline-details
      :name="candidate.displayName"
      :avatar-url="candidate.avatar"
      :username="candidate.username"
      :user-id="candidate.id"
    />
    <AccountButtonGroup>
      <AccountButton primary @click="emit('switchAccount')">
        {{ t('确认登录', 'Confirm sign-in') }}
      </AccountButton>
      <AccountButton @click="emit('changeMethod')">{{
        t('改用其他登录方式', 'Use another sign-in method')
      }}</AccountButton>
      <AccountNavButton hide-arrow @click="emit('cancel')">{{ t('取消登录', 'Cancel sign-in') }}</AccountNavButton>
    </AccountButtonGroup>
  </template>
</template>
