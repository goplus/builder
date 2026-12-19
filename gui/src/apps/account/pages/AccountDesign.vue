<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'

import type { IdentityProvider, PasswordSignInPayload } from '@/apis/account'
import { canRemove } from '@/components/account/account-method'
import AccountConsent from '@/components/account/AccountConsent.vue'
import AccountMethods from '@/components/account/AccountMethods.vue'
import AccountProfile from '@/components/account/AccountProfile.vue'
import AccountRemove from '@/components/account/AccountRemove.vue'
import AccountAvatar from '@/components/account/sign-in/AccountAvatar.vue'
import AccountLayout from '@/components/account/sign-in/AccountLayout.vue'
import CurrentAccount from '@/components/account/sign-in/CurrentAccount.vue'
import SignInMethods from '@/components/account/sign-in/SignInMethods.vue'
import PasswordSection from '@/components/account/sign-in/password-section/PasswordSection.vue'
import { providerIcons, signInProviders } from '@/components/account/sign-in/provider-button/provider'
import logo from '@/components/account/sign-in/logo.svg'
import { UIButton, UIIcon, UILoading, UISelect, UISelectOption } from '@/components/ui'
import { useI18n } from '@/utils/i18n'

import {
  firstStep,
  identity,
  initialState,
  previewProviders,
  sceneKeys,
  scenes,
  type Scene,
  type Step
} from './account-preview'
import AccountAssist from './AccountAssist.vue'

const params = new URLSearchParams(location.search)
const review = import.meta.env.PROD || params.get('review') === '1'
const domestic = params.get('region') !== 'global'
const initial = params.get('scene') as Scene
const i18n = useI18n()
const en = computed(() => i18n.lang.value === 'en')
const t = (zh: string, english: string) => (en.value ? english : zh)
const label = (provider: string) => (provider === '微信' ? t('微信', 'WeChat') : provider)
const icons: Record<string, string> = Object.fromEntries(
  previewProviders.map((p) => [p.displayName, providerIcons[p.name].color])
)

// Restore this tab's review data only. Unsubmitted fields and passwords never enter the snapshot.
const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | null
const snapshot = navigation?.type === 'navigate' ? null : history.state?.accountPreview
const state = ref<ReturnType<typeof initialState>>(
  snapshot?.state ?? initialState(sceneKeys.includes(initial) ? initial : 'login')
)
i18n.setLang(snapshot?.lang ?? (params.get('lang') === 'en' ? 'en' : 'zh'))
watch(
  [state, i18n.lang],
  ([data, lang]) => {
    history.replaceState({ ...history.state, accountPreview: { state: JSON.parse(JSON.stringify(data)), lang } }, '')
  },
  { deep: true, immediate: true }
)
const page = computed(() => state.value.step)
const otherLogin = computed(() => page.value === 'login' && state.value.more)
const otherMethods = computed(() => ['verify', 'add'].includes(page.value) && state.value.otherMethods)
const reviewScene = computed(() => {
  if (page.value === 'login') return otherLogin.value ? 'other' : 'login'
  const scene = state.value.scene
  return firstStep(scene) === page.value ? scene : page.value
})
const account = computed(() => state.value.accounts[Math.max(0, state.value.active)])
const target = computed(() => state.value.accounts[state.value.target])
const candidate = computed(() => state.value.accounts[state.value.candidate])
const pending = computed(() => state.value.pending)
const managing = computed(() => state.value.purpose !== 'login')
const mini = computed(() => state.value.scene === 'assist')
const appName = computed(() => (mini.value ? 'XAtom' : 'XBuilder'))
const providers = computed(() => {
  const choices = signInProviders(previewProviders, domestic).filter((p) => {
    if (state.value.scene === 'disabled' && p.name === 'github') return false
    if (page.value !== 'verify') return true
    if (mini.value) return p.name === 'github'
    return !target.value || target.value.methods.some((m) => m.enabled && m.provider === p.displayName)
  })
  if (page.value === 'add') {
    const linked = (p: IdentityProvider) => account.value.methods.some((m) => m.provider === p.displayName)
    choices.sort((a, b) => Number(linked(a)) - Number(linked(b)))
  }
  return choices
})
const visibleMethods = computed(() => (otherMethods.value ? providers.value.slice(2) : providers.value.slice(0, 2)))
const grantMode = computed(() => {
  if (account.value.grant === 'none') return 'first'
  if (state.value.scene === 'expanded' && account.value.grant === 'read') return 'expanded'
  return 'covered'
})
const permissions = computed(() => {
  const list = [t('查看你的账号资料', 'View your account profile')]
  if (state.value.scene === 'expanded')
    list.push(t('修改你的昵称和头像', 'Update your display name and profile picture'))
  return list
})
const title = computed(() => {
  if (otherMethods.value)
    return page.value === 'verify'
      ? t('其他验证方式', 'Other ways to verify')
      : t('其他登录方式', 'Other sign-in options')
  if (page.value === 'verify' && target.value) return t('验证账号', 'Verify your account')
  if (page.value === 'link')
    return t('绑定 ' + label(pending.value.provider) + ' 登录', 'Link ' + label(pending.value.provider))
  if (page.value === 'cancelled' && grantMode.value === 'covered') return t('已取消访问', 'Access canceled')
  return scenes[page.value][en.value ? 1 : 0]
})
const notice = computed(() => {
  const provider = label(pending.value.provider)
  switch (state.value.notice) {
    case 'created':
      return t('账号已创建。', 'Account created.')
    case 'linked':
      return t(provider + ' 已绑定。', provider + ' linked.')
    case 'removed':
      return t('已移除 ' + provider + ' 登录方式。', provider + ' removed.')
    case 'already':
      return t('这个 ' + provider + ' 账号已绑定。', 'This ' + provider + ' account is already linked.')
    default:
      return null
  }
})
const error = computed(() => {
  switch (state.value.issue) {
    case 'verification':
      return t('验证未通过，请重试或改用其他方式。', 'Verification failed. Try again or use another method.')
    case 'password':
      return target.value && page.value === 'proof'
        ? t('密码有误，请重试。', 'Incorrect password. Try again.')
        : t('用户名或密码有误，请重试。', 'Incorrect username or password. Try again.')
    case 'occupied':
      return t(
        '这个 ' + label(pending.value.provider) + ' 账号已绑定其他账号，请换一个。',
        'This ' + label(pending.value.provider) + ' account is linked elsewhere. Try another one.'
      )
    case 'interrupted':
      return t('已取消验证。你可以重试或选择其他方式。', 'Verification canceled. Try again or choose another method.')
    default:
      return null
  }
})
const back = computed<Step | null>(() => {
  switch (page.value) {
    case 'login':
      return state.value.active >= 0 ? 'current' : null
    case 'password':
    case 'switch':
    case 'choose':
      return 'login'
    case 'create':
      return 'choose'
    case 'assist':
      return 'verify'
    case 'verify':
      return state.value.purpose === 'add' ? 'add' : managing.value ? 'manage' : mini.value ? null : 'choose'
    case 'proof':
    case 'link':
    case 'remove':
      return 'verify'
    case 'add':
      return 'manage'
    default:
      return null
  }
})
const cancelLabel = computed(() => {
  if (managing.value) {
    if (back.value === 'manage' && !otherMethods.value) return null
    return t('取消操作', 'Cancel')
  }
  if (
    [
      'login',
      'current',
      'password',
      'switch',
      'choose',
      'create',
      'verify',
      'proof',
      'proofExpired',
      'link',
      'assist',
      'wait'
    ].includes(page.value)
  )
    return t('取消登录', 'Cancel sign-in')
  return null
})

const authenticating = ref<string | null>(null)
let previewTimer: number | null = null
function stopPreview() {
  if (previewTimer != null) window.clearTimeout(previewTimer)
  previewTimer = null
  authenticating.value = null
}
onBeforeUnmount(stopPreview)
function start(scene: Scene) {
  stopPreview()
  state.value = initialState(scene)
}
function go(step: Step) {
  stopPreview()
  const s = state.value
  if (!(step === 'proof' || (step === 'verify' && s.step === 'proof'))) s.otherMethods = false
  s.step = step
  s.issue = null
  if (step === 'login' || step === 'manage' || step === 'current') {
    s.purpose = 'login'
    s.target = -1
  }
  if (step === 'choose') s.target = -1
  if (!['consent', 'done', 'denied', 'cancelled'].includes(step)) s.notice = null
}

function showOtherMethods() {
  state.value.issue = null
  state.value.otherMethods = true
}

function goBack() {
  if (authenticating.value) {
    stopPreview()
    return
  }
  if (otherLogin.value) state.value.more = false
  else if (otherMethods.value) {
    state.value.otherMethods = false
    state.value.issue = null
  } else if (back.value) go(back.value)
}

function signIn(index: number, continuing = false) {
  state.value.active = index
  if (state.value.scene === 'local') go('manage')
  else if (continuing && grantMode.value === 'covered') go('done')
  else go('consent')
}
function approve() {
  if (grantMode.value !== 'covered') account.value.grant = state.value.scene === 'expanded' ? 'write' : 'read'
  go('done')
}
function bindCurrent() {
  state.value.target = state.value.active
  go('verify')
}
function logout() {
  state.value.active = -1
  useAnother()
}
function useAnother() {
  state.value.more = false
  go('login')
}
function chooseProvider(provider: string) {
  if (authenticating.value) return
  if (mini.value && provider === 'GitHub') {
    go('assist')
    return
  }
  state.value.issue = null
  authenticating.value = provider
  // A local fixture stands in for the provider round trip. Never open a live provider from /design.
  previewTimer = window.setTimeout(() => {
    stopPreview()
    returned(provider)
  }, 600)
}
function returned(provider: string) {
  const s = state.value
  const owner = s.accounts.findIndex((a) => a.methods.some((m) => m.enabled && m.provider === provider))
  if (page.value === 'verify') {
    const index = s.target >= 0 ? s.target : owner
    if (!s.accounts[index]?.methods.some((m) => m.enabled && m.provider === provider)) {
      s.issue = 'verification'
      return
    }
    verified(index)
    return
  }
  if (page.value === 'add') {
    const existing = account.value.methods.filter((m) => m.provider === provider)
    if (owner >= 0 && owner !== s.active && !existing.length) {
      s.pending = identity(provider, 'occupied', null, '')
      s.issue = 'occupied'
      return
    }
    if (existing.length && (provider !== 'GitHub' || existing.length >= 2)) {
      s.pending = existing[0]
      go('manage')
      s.notice = 'already'
      return
    }
    const second = existing.length > 0 && existing[0].nickname !== 'jia-dev'
    s.pending = identity(provider, second ? 'gh2' : provider, second ? 'jia-dev' : 'Rowan', '2026-12-19')
    s.target = s.active
    go('verify')
    return
  }
  if (owner < 0) {
    s.pending = identity(provider, provider, 'Rowan', '2026-12-19')
    go('choose')
  } else if (s.active >= 0 && owner !== s.active) {
    s.candidate = owner
    s.pending = s.accounts[owner].methods.find((m) => m.provider === provider)!
    go('switch')
  } else signIn(owner)
}
function verified(index: number) {
  state.value.target = index
  go(state.value.purpose === 'remove' ? 'remove' : 'link')
}
function submitPassword({ username, password }: PasswordSignInPayload) {
  const index = state.value.accounts.findIndex((a) => a.username.toLowerCase() === username.toLowerCase())
  if (index < 0 || password !== 'demo' || (page.value === 'proof' && target.value && index !== state.value.target)) {
    state.value.issue = 'password'
    return
  }
  if (page.value === 'proof') verified(index)
  else signIn(index)
}
function create(username: string, displayName: string, custom: boolean) {
  const index =
    state.value.accounts.push({
      username,
      displayName,
      avatar: custom ? pending.value.avatar ?? '' : '',
      methods: [pending.value],
      grant: 'none'
    }) - 1
  signIn(index)
  state.value.notice = 'created'
}
function add() {
  state.value.purpose = 'add'
  state.value.target = state.value.active
  go('add')
}
function link() {
  if (page.value !== 'link' || !target.value) return
  target.value.methods.push(pending.value)
  if (managing.value) go('manage')
  else signIn(state.value.target)
  state.value.notice = 'linked'
}
function verifyRemoval(id: string) {
  if (!canRemove(account.value.methods, id)) return
  state.value.purpose = 'remove'
  state.value.selectedId = id
  state.value.target = state.value.active
  go('verify')
}
function remove() {
  const s = state.value
  if (page.value !== 'remove' || !canRemove(account.value.methods, s.selectedId)) return
  const index = account.value.methods.findIndex((m) => m.id === s.selectedId)
  s.pending = account.value.methods.splice(index, 1)[0]
  go('manage')
  s.notice = 'removed'
}
</script>

<template>
  <AccountLayout
    :step="authenticating ? 'redirect' : otherLogin ? 'other' : otherMethods ? 'otherMethods' : page"
    :wide="page === 'manage'"
    :back="otherLogin || otherMethods || back != null || !!authenticating"
    :cancel-label="cancelLabel"
    @back="goBack"
    @cancel="go(managing ? 'manage' : 'cancelled')"
  >
    <div v-if="authenticating" class="flex min-h-45 flex-col items-center justify-center gap-5" role="status">
      <UILoading />
      <p>{{ t('正在跳转至 ' + label(authenticating) + '…', 'Redirecting to ' + label(authenticating) + '…') }}</p>
    </div>
    <SignInMethods
      v-else-if="page === 'login'"
      :secondary="state.more"
      :providers="providers"
      :domestic="domestic"
      @more="state.more = true"
      @provider="(p) => chooseProvider(p.displayName)"
      @password="go('password')"
    />
    <CurrentAccount
      v-else-if="page === 'current'"
      :user="account"
      :switching="false"
      @continue="signIn(state.active, true)"
      @switch-account="useAnother"
    />
    <template v-else-if="page === 'password' || page === 'proof'">
      <PasswordSection
        :is-submitting="false"
        :retry-after="null"
        :verify="page === 'proof'"
        :target-username="page === 'proof' ? target?.username ?? null : null"
        @submit="submitPassword"
      />
      <p v-if="error" class="text-danger-500" role="alert">{{ error }}</p>
    </template>
    <AccountConsent
      v-else-if="page === 'consent'"
      :en="en"
      :app-name="appName"
      :app-logo="mini ? null : logo"
      :username="account.username"
      :name="account.displayName"
      :avatar="account.displayName[0]"
      :avatar-url="account.avatar"
      :permissions="permissions"
      :notice="notice"
      :mode="grantMode"
      :allow-switch="!mini"
      @approve="approve"
      @decline="go(grantMode === 'covered' ? 'cancelled' : 'denied')"
      @switch-account="useAnother"
    />
    <AccountAssist v-else-if="page === 'assist'" :en="en" :icon="icons.GitHub" @confirm="verified(0)" />
    <template v-else>
      <UIIcon v-if="page === 'done'" type="success" class="size-16 self-center text-success-main" />
      <div class="text-center">
        <h1 class="m-0 text-2xl">{{ title }}</h1>
        <p v-if="page === 'verify'" class="mt-2">
          {{
            target
              ? '@' + target.username
              : t('选择你以前用过的登录方式。', 'Choose a sign-in method you’ve used before.')
          }}
        </p>
        <p v-else-if="page === 'add'" class="mt-2">@{{ account.username }}</p>
      </div>
      <p v-if="notice && page === 'manage'" role="status" class="rounded-md bg-success-100 p-3 text-title">
        {{ notice }}
      </p>
      <p v-if="error" role="alert" class="text-danger-500">{{ error }}</p>
      <div v-if="page === 'add' || page === 'verify'" class="flex flex-col gap-3">
        <UIButton
          v-for="provider of visibleMethods"
          :key="provider.name"
          type="white"
          size="large"
          class="w-full px-2"
          @click="chooseProvider(provider.displayName)"
        >
          <img :src="icons[provider.displayName]" class="size-5" alt="" />{{ label(provider.displayName) }}
        </UIButton>
        <button
          v-if="!otherMethods && providers.length > 2"
          type="button"
          class="link-boring flex min-h-10 cursor-pointer items-center justify-center gap-1 self-center border-none bg-transparent p-0 text-base text-text"
          @click="showOtherMethods"
        >
          {{
            page === 'verify'
              ? t('更多验证方式', 'More verification options')
              : t('更多登录方式', 'More sign-in options')
          }}
          <UIIcon type="arrowRightSmall" />
        </button>
        <UIButton
          v-else-if="page === 'verify' && !mini"
          :type="providers.length ? 'white' : 'primary'"
          size="large"
          @click="go('proof')"
        >
          {{ t('密码验证', 'Verify with a password') }}
        </UIButton>
      </div>
      <div v-else-if="page === 'choose'" class="flex flex-col gap-3">
        <UIButton v-if="state.active >= 0" size="large" class="h-auto min-h-10 w-full px-3" @click="bindCurrent">
          {{ t('绑定到', 'Link to') }} @{{ account.username }}
        </UIButton>
        <UIButton type="white" size="large" class="h-auto w-full px-3 py-4 text-left" @click="go('verify')">
          <UIIcon type="folder" class="size-5 shrink-0" />
          <span class="flex-1 text-title">
            {{
              state.active >= 0
                ? t('绑定到其他账号', 'Link to another account')
                : t('绑定到已有账号', 'Link to my account')
            }}
            <small class="mt-1 block text-xs text-text">{{
              t('继续使用原账号里的作品。', 'Keep your existing projects.')
            }}</small> </span
          ><UIIcon type="arrowRightSmall" />
        </UIButton>
        <UIButton type="white" size="large" class="h-auto w-full px-3 py-4 text-left" @click="go('create')">
          <UIIcon type="plus" class="size-5 shrink-0" />
          <span class="flex-1 text-title">
            {{ t('创建新账号', 'Create a new account') }}
            <small class="mt-1 block text-xs text-text">{{
              t('原账号的作品不会转入。', 'Existing projects won’t transfer.')
            }}</small> </span
          ><UIIcon type="arrowRightSmall" />
        </UIButton>
      </div>
      <template v-else-if="page === 'create'">
        <p v-if="state.active >= 0">
          {{
            t(
              '创建后将退出 @' + account.username + '，登录新账号。',
              'You’ll sign out of @' + account.username + ' and into the new account.'
            )
          }}
        </p>
        <AccountProfile
          :provider="label(pending.provider)"
          :icon="icons[pending.provider]"
          :en="en"
          :suggested-username="pending.nickname ? 'rowan' : 'builder_207'"
          :suggested-name="pending.nickname"
          :avatar-url="pending.avatar"
          :username-taken="(value) => state.accounts.some((a) => a.username.toLowerCase() === value)"
          @create="create"
        />
      </template>
      <AccountMethods
        v-else-if="page === 'manage'"
        :en="en"
        :methods="account.methods"
        :icons="icons"
        :username="account.username"
        :name="account.displayName"
        :avatar="account.displayName[0]"
        :avatar-url="account.avatar"
        @logout="logout"
        @remove="verifyRemoval"
        @add="add"
      />
      <AccountRemove
        v-else-if="page === 'remove'"
        :en="en"
        :methods="account.methods"
        :icons="icons"
        :selected-id="state.selectedId"
        @confirm="remove"
      />
      <template v-else-if="page === 'link' && target">
        <div class="flex flex-col gap-4 rounded-md bg-grey-300 p-4">
          <div class="flex items-center gap-3">
            <img
              :src="pending.avatar || icons[pending.provider]"
              class="size-10 shrink-0 rounded-full object-contain"
              alt=""
            />
            <div class="min-w-0">
              <p>{{ label(pending.provider) }}</p>
              <span v-if="pending.nickname" class="text-xl">{{ pending.nickname }}</span>
            </div>
          </div>
          <div class="flex items-center gap-3">
            <AccountAvatar :src="target.avatar" :initial="target.displayName[0]" class="size-10" />
            <div class="min-w-0">
              <p>XBuilder</p>
              {{ target.displayName }} @{{ target.username }}
            </div>
          </div>
        </div>
        <p v-if="state.active >= 0 && state.active !== state.target">
          {{
            t(
              '绑定后将退出 @' + account.username + '，登录 @' + target.username + '。',
              'You’ll switch from @' + account.username + ' to @' + target.username + ' after linking.'
            )
          }}
        </p>
        <p v-else>
          {{
            t(
              '绑定后，你可以用 ' + label(pending.provider) + ' 登录 @' + target.username + '。',
              'You’ll be able to sign in to @' + target.username + ' with ' + label(pending.provider) + '.'
            )
          }}
        </p>
        <UIButton size="large" @click="link">{{
          managing ? t('确认添加', 'Add method') : t('绑定并登录', 'Link and sign in')
        }}</UIButton>
      </template>
      <template v-else-if="page === 'switch'">
        <div
          v-for="(user, i) in [account, candidate]"
          :key="user.username"
          class="flex min-w-0 items-center gap-3 rounded-md bg-grey-300 p-4"
        >
          <AccountAvatar :src="user.avatar" :initial="user.displayName[0]" class="size-10" />
          <div class="min-w-0">
            <p>
              {{
                i === 0
                  ? t('当前账号', 'Current account')
                  : t('刚刚通过 ' + label(pending.provider) + ' 验证', 'Verified with ' + label(pending.provider))
              }}
            </p>
            {{ user.displayName }} @{{ user.username }}
          </div>
        </div>
        <p>
          {{
            t(
              '切换账号后，将退出 @' + account.username + '。',
              'Switching accounts will sign you out of @' + account.username + '.'
            )
          }}
        </p>
        <div class="flex flex-col gap-3">
          <UIButton size="large" class="h-auto min-h-10 w-full px-2" @click="signIn(state.active, true)"
            >{{ t('继续使用', 'Continue as') }} @{{ account.username }}</UIButton
          >
          <UIButton type="white" size="large" class="h-auto min-h-10 w-full px-2" @click="signIn(state.candidate)"
            >{{ t('切换到', 'Switch to') }} @{{ candidate.username }}</UIButton
          >
        </div>
      </template>
      <template v-else-if="page === 'wait'">
        <UILoading class="h-8" />
        <p>{{ t('请在微信中完成验证，然后回到这里。', 'Complete verification in WeChat, then return here.') }}</p>
        <UIButton size="large" @click="signIn(0)">{{ t('检查验证结果', 'Check result') }}</UIButton>
      </template>
      <template v-else-if="page === 'proofExpired'">
        <p>
          {{
            t(
              '请重新验证 @' + target?.username + '，再继续绑定。',
              'Verify @' + target?.username + ' again to finish linking.'
            )
          }}
        </p>
        <UIButton size="large" @click="go('verify')">{{ t('重新验证', 'Verify again') }}</UIButton>
      </template>
      <template v-else-if="page === 'expired' || page === 'invalid' || page === 'offline'">
        <p>
          {{
            page === 'offline'
              ? t('请检查网络连接后重试。', 'Check your connection and try again.')
              : t('请返回 XBuilder 重新登录。', 'Return to XBuilder to sign in again.')
          }}
        </p>
        <UIButton size="large" @click="page === 'offline' ? go('choose') : start('login')">
          {{ page === 'offline' ? t('重试', 'Retry') : t('返回 XBuilder', 'Return to XBuilder') }}
        </UIButton>
      </template>
      <template v-else>
        <p class="text-center">
          {{
            page === 'done'
              ? t(
                  '已用 @' + account.username + ' 登录 ' + appName + '。',
                  'Signed in to ' + appName + ' as @' + account.username + '.'
                )
              : grantMode === 'covered' || grantMode === 'expanded'
                ? t('已有授权保持不变。', 'Your existing permissions haven’t changed.')
                : t(appName + ' 未获得本次访问权限。', appName + ' did not receive access.')
          }}
        </p>
        <p v-if="notice && page !== 'done'" class="text-center" role="status">{{ notice }}</p>
        <UIButton v-if="!mini && state.active >= 0" size="large" class="w-full px-2" @click="go('manage')">{{
          t('管理登录方式', 'Manage sign-in methods')
        }}</UIButton>
        <button
          v-if="page !== 'done'"
          type="button"
          class="link-boring min-h-8 cursor-pointer border-none bg-transparent p-0 text-base text-text"
          @click="useAnother"
        >
          {{ t('返回登录页', 'Back to sign-in') }}
        </button>
      </template>
    </template>

    <template v-if="review" #footer>
      <footer class="flex flex-wrap items-center justify-center gap-3 p-4 text-sm text-grey-900">
        <label class="flex items-center gap-2"
          >{{ t('设计评审', 'Design review') }}
          <UISelect
            :key="String(en)"
            class="w-52"
            :value="reviewScene"
            @update:value="(value) => value && start(value as Scene)"
          >
            <UISelectOption v-for="(p, i) in sceneKeys" :key="p" :value="p"
              >{{ String(i + 1).padStart(2, '0') }} · {{ scenes[p][en ? 1 : 0] }}</UISelectOption
            >
          </UISelect>
        </label>
        <button
          type="button"
          class="link-boring min-h-8 cursor-pointer border-none bg-transparent p-0 text-base text-text"
          @click="start('login')"
        >
          {{ t('重置', 'Reset') }}
        </button>
        <button
          v-if="page === 'done' && !mini"
          type="button"
          class="link-boring min-h-8 cursor-pointer border-none bg-transparent p-0 text-base text-text"
          @click="go('current')"
        >
          {{ t('模拟再次登录', 'Simulate next sign-in') }}
        </button>
      </footer>
    </template>
  </AccountLayout>
</template>

<style scoped>
p:not([role='alert']) {
  margin-bottom: 0;
  color: var(--ui-color-text);
}
</style>
