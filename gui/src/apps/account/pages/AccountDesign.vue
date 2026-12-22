<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'

import AccountButton from '@/components/account/AccountButton.vue'
import type { IdentityProvider, PasswordSignInPayload } from '@/apis/account'
import { canRemove } from '@/components/account/account-method'
import AccountConsent from '@/components/account/AccountConsent.vue'
import AccountMethods from '@/components/account/AccountMethods.vue'
import AccountProfile from '@/components/account/AccountProfile.vue'
import AccountRemove from '@/components/account/AccountRemove.vue'
import AccountAvatar from '@/components/account/sign-in/AccountAvatar.vue'
import AccountLayout from '@/components/account/sign-in/AccountLayout.vue'
import CurrentAccount from '@/components/account/sign-in/CurrentAccount.vue'
import MethodOptions from '@/components/account/sign-in/MethodOptions.vue'
import SignInMethods from '@/components/account/sign-in/SignInMethods.vue'
import PasswordSection from '@/components/account/sign-in/password-section/PasswordSection.vue'
import { providerIcons, signInProviders } from '@/components/account/sign-in/provider-button/provider'
import logo from '@/components/account/sign-in/logo.svg'
import { UIButton, UIIcon, UILoading, UISelect, UISelectOption } from '@/components/ui'
import { useI18n } from '@/utils/i18n'
import { spacingTextZh } from '@/utils/utils'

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
const onlinePreview = location.protocol !== 'file:'
const fromHome = onlinePreview && import.meta.env.PROD && params.get('from') === 'home'
// Only return to a public project that launched this preview. Never accept a callback URL from the query.
const source = document.referrer ? new URL(document.referrer) : null
const projectPath =
  import.meta.env.PROD &&
  params.get('from') === 'project' &&
  source?.origin === location.origin &&
  /^\/project\/[^/]+\/[^/]+\/?$/.test(source.pathname)
    ? source.pathname
    : null
const launchedFromBuilder = fromHome || projectPath != null
function returnToBuilder() {
  location.replace(projectPath ?? '/')
}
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
// A return to the project unloads the preview. Carry only a method ID into the next visit in this tab.
if (launchedFromBuilder) {
  const key = 'xbuilder-account-preview-last-method'
  try {
    state.value.lastMethod = sessionStorage.getItem(key) ?? ''
  } catch {
    // Storage can be disabled on shared devices.
  }
  watch(
    () => state.value.lastMethod,
    (method) => {
      try {
        if (method) sessionStorage.setItem(key, method)
        else sessionStorage.removeItem(key)
      } catch {
        // The hint is optional.
      }
    },
    { flush: 'sync' }
  )
}
const page = computed(() => state.value.step)
const otherLogin = computed(() => page.value === 'login' && state.value.more)
const otherMethods = computed(() => ['verify', 'add'].includes(page.value) && state.value.otherMethods)
const mini = computed(() => state.value.scene === 'assist' || state.value.scene === 'wechat')
const native = computed(() => state.value.scene === 'ios' || state.value.scene === 'android')
const crossPlatform = computed(() => mini.value || native.value)
const platform = computed(() => (state.value.scene === 'ios' ? 'iOS' : 'Android'))
const inCaller = computed(() => crossPlatform.value && state.value.handoff !== 'active')
const result = computed(() => ['done', 'denied', 'cancelled'].includes(page.value))
const platformContext = computed(() => {
  if (inCaller.value || page.value === 'wechat' || (native.value && !state.value.route)) return 'XAtom'
  if (mini.value) return t('XBuilder 小程序', 'XBuilder mini program')
  if (state.value.route === 'app') return 'XBuilder App'
  return state.value.scene === 'ios' ? t('系统认证窗口', 'System sign-in window') : t('系统浏览器', 'System browser')
})
const reviewScene = computed(() => {
  if (crossPlatform.value) return state.value.scene
  if (otherLogin.value) return 'other'
  const scene = state.value.scene
  return firstStep(scene) === page.value ? scene : page.value
})
watch(
  [state, i18n.lang],
  ([data, lang]) => {
    const url = new URL(location.href)
    if (reviewScene.value === 'login') url.searchParams.delete('scene')
    else url.searchParams.set('scene', reviewScene.value)
    if (lang === 'en' || url.searchParams.has('lang')) url.searchParams.set('lang', lang)
    history.replaceState(
      { ...history.state, accountPreview: { state: JSON.parse(JSON.stringify(data)), lang } },
      '',
      url.protocol === 'file:' ? null : url
    )
  },
  { deep: true, immediate: true }
)
const account = computed(() => state.value.accounts[Math.max(0, state.value.active)])
const target = computed(() => state.value.accounts[state.value.target])
const candidate = computed(() => state.value.accounts[state.value.candidate])
const pending = computed(() => state.value.pending)
const identityLabel = computed(() => {
  const { provider, nickname, boundAt } = pending.value
  return [label(provider), nickname || boundAt].filter(Boolean).join(' · ')
})
const canReselect = computed(() => state.value.purpose === 'login' && !mini.value)
const verificationHint = computed(() => {
  if (!target.value)
    return t('选择上次登录的方式，找到以前的作品。', 'Choose how you signed in last time to find your projects.')
  const username = '@' + target.value.username
  const name = identityLabel.value
  if (state.value.purpose === 'remove')
    return t(
      '请先验证 ' + username + '，再移除「' + name + '」。',
      'Verify ' + username + ' before removing ' + name + '.'
    )
  return t(
    '请先验证 ' + username + '，再添加「' + name + '」。',
    'Verify ' + username + ' before linking ' + name + '.'
  )
})
const managing = computed(() => state.value.purpose !== 'login')
const appName = computed(() => (crossPlatform.value ? 'XAtom' : 'XBuilder'))
const providers = computed(() => {
  const choices = signInProviders(previewProviders, domestic).filter((p) => {
    if (state.value.scene === 'disabled' && p.name === 'github') return false
    if (!['verify', 'proof'].includes(page.value)) return true
    if (mini.value) return p.name === 'github'
    if (!target.value) return p.displayName !== pending.value.provider
    return target.value.methods.some((m) => m.enabled && m.provider === p.displayName)
  })
  if (page.value === 'add') {
    const linked = (p: IdentityProvider) => account.value.methods.some((m) => m.provider === p.displayName)
    choices.sort((a, b) => Number(linked(a)) - Number(linked(b)))
  }
  return choices
})
const grantMode = computed(() => {
  if (account.value.grant === 'none') return 'first'
  if (state.value.scene === 'expanded' && account.value.grant === 'read') return 'expanded'
  return 'covered'
})
const permissions = computed(() => {
  const list = [
    {
      label: crossPlatform.value
        ? t('查看你的昵称、头像等账号资料', 'View your profile, including your name and picture')
        : state.value.scene === 'expanded'
          ? t('查看你的账号资料', 'View your profile')
          : t(
              'XBuilder 会读取你的账号资料，在作品上显示昵称和头像。',
              'XBuilder will read your profile to show your name and picture on your projects.'
            ),
      added: false
    }
  ]
  if (state.value.scene === 'expanded')
    list.push({ label: t('修改你的昵称和头像', 'Change your name and picture'), added: grantMode.value === 'expanded' })
  return list
})
const title = computed(() => {
  if (otherMethods.value)
    return page.value === 'verify'
      ? t('其他验证方式', 'Other ways to verify')
      : t('其他登录方式', 'Other sign-in options')
  if (page.value === 'verify' && target.value) return t('验证账号', 'Verify your account')
  if (page.value === 'link')
    return t(
      spacingTextZh('以后也用' + label(pending.value.provider) + '登录？'),
      'Sign in with ' + label(pending.value.provider) + ' too?'
    )
  return scenes[page.value][en.value ? 1 : 0]
})
const notice = computed(() => {
  const provider = label(pending.value.provider)
  switch (state.value.notice) {
    case 'created':
      return t('账号已创建。', 'Account created.')
    case 'linked':
      return t(spacingTextZh(provider + '已绑定。'), provider + ' linked.')
    case 'removed':
      return t('已移除「' + identityLabel.value + '」。', identityLabel.value + ' removed.')
    case 'already':
      return t(spacingTextZh('这个' + provider + '账号已绑定。'), 'This ' + provider + ' account is already linked.')
    default:
      return null
  }
})
const consentNotice = computed(() => {
  if (state.value.notice === 'created')
    return t('账号已创建，取消登录也不会删除账号。', 'Your new account will stay even if you cancel sign-in.')
  if (state.value.notice === 'linked') {
    const provider = label(pending.value.provider)
    return t(
      spacingTextZh('已添加' + provider) + '，取消登录也会保留。',
      'You can still sign in with ' + provider + ' if you cancel.'
    )
  }
  return null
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
        spacingTextZh('这个' + label(pending.value.provider) + '账号已绑定其他账号，请换一个。'),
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
    case 'wechat':
    case 'ios':
    case 'android':
      return 'platforms'
    case 'login':
      if (native.value && state.value.active >= 0) return 'consent'
      return state.value.active >= 0 ? 'current' : null
    case 'password':
    case 'switch':
      return 'login'
    case 'choose':
      return mini.value ? 'wechat' : 'login'
    case 'create':
      return 'choose'
    case 'assist':
      return 'verify'
    case 'verify':
      return state.value.purpose === 'add' ? 'add' : managing.value ? 'manage' : 'choose'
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
  if (inCaller.value) return state.value.handoff === 'paused' && !result.value ? t('取消登录', 'Cancel sign-in') : null
  if (managing.value) {
    if (back.value === 'manage' && !otherMethods.value) return null
    return t('取消操作', 'Cancel')
  }
  if (
    [
      'login',
      'current',
      'consent',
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
function openAccount(route: 'system' | 'app') {
  state.value.route = route
  // The system browser and XBuilder app have independent example sessions.
  state.value.active = route === 'system' ? 0 : 1
  go('consent')
}
function pauseSignIn() {
  stopPreview()
  state.value.handoff = 'paused'
}
function go(step: Step) {
  if (step === 'platforms') return start(step)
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
  } else if (page.value === 'link' && canReselect.value) retryVerification()
  else if (back.value) go(back.value)
}

function retryVerification() {
  if (canReselect.value) state.value.target = -1
  state.value.otherMethods = false
  go('verify')
}

function cancel() {
  if (inCaller.value) state.value.handoff = 'returned'
  if (!managing.value && !crossPlatform.value && launchedFromBuilder) {
    returnToBuilder()
    return
  }
  go(managing.value ? 'manage' : 'cancelled')
}

function finishSignIn() {
  if (launchedFromBuilder && !crossPlatform.value) returnToBuilder()
  else go('done')
}

function signIn(index: number, provider?: string) {
  const s = state.value
  s.active = index
  s.signInMethod =
    provider === 'password' ? provider : previewProviders.find((p) => p.displayName === provider)?.name ?? ''
  if (s.scene === 'local') {
    s.lastMethod = s.signInMethod
    go('manage')
  } else if (!provider && grantMode.value === 'covered') finishSignIn()
  else go('consent')
}
function approve() {
  if (grantMode.value !== 'covered') account.value.grant = state.value.scene === 'expanded' ? 'write' : 'read'
  if (state.value.signInMethod) state.value.lastMethod = state.value.signInMethod
  finishSignIn()
}
function bindCurrent() {
  state.value.target = state.value.active
  go('verify')
}
function logout() {
  state.value.active = -1
  state.value.lastMethod = ''
  useAnother()
}
function useAnother() {
  state.value.more = false
  go('login')
}
function chooseProvider(provider: string) {
  if (authenticating.value) return
  if (mini.value && provider === 'GitHub') {
    state.value.assistStage = 'start'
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
    const second = existing.length > 0 && existing[0].id !== 'gh2'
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
  } else signIn(owner, provider)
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
  else signIn(index, 'password')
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
  signIn(index, pending.value.provider)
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
  else signIn(state.value.target, pending.value.provider)
  state.value.notice = 'linked'
}
function verifyRemoval(id: string) {
  if (!canRemove(account.value.methods, id)) return
  state.value.purpose = 'remove'
  state.value.pending = account.value.methods.find((method) => method.id === id)!
  state.value.selectedId = id
  state.value.target = state.value.active
  go('verify')
}
function remove() {
  const s = state.value
  if (page.value !== 'remove' || !canRemove(account.value.methods, s.selectedId)) return
  const index = account.value.methods.findIndex((m) => m.id === s.selectedId)
  s.pending = account.value.methods.splice(index, 1)[0]
  if (previewProviders.some((p) => p.displayName === s.pending.provider && p.name === s.lastMethod)) s.lastMethod = ''
  go('manage')
  s.notice = 'removed'
}
</script>

<template>
  <AccountLayout
    :step="
      inCaller
        ? state.handoff
        : authenticating
          ? 'redirect'
          : otherLogin
            ? 'other'
            : otherMethods
              ? 'otherMethods'
              : page
    "
    :management="page === 'manage' || managing"
    :back="!inCaller && (!!authenticating || (!otherLogin && !otherMethods && page !== 'assist' && back != null))"
    :back-label="
      page === 'link' && canReselect && !authenticating
        ? t('换一个 XBuilder 账号', 'Choose another XBuilder account')
        : undefined
    "
    :cancel-label="cancelLabel"
    @back="goBack"
    @cancel="cancel"
  >
    <p v-if="crossPlatform && (page !== 'assist' || inCaller)" class="text-center text-sm text-grey-900">
      {{ mini ? t('微信', 'WeChat') : platform }} · {{ platformContext }}
    </p>
    <template v-if="page === 'platforms'">
      <h1 class="m-0 text-center text-2xl">{{ title }}</h1>
      <div class="flex flex-col gap-4">
        <AccountButton @click="start('wechat')">{{ t('微信小程序', 'WeChat mini program') }}</AccountButton>
        <AccountButton @click="start('ios')">iOS</AccountButton>
        <AccountButton @click="start('android')">Android</AccountButton>
      </div>
    </template>
    <template v-else-if="state.handoff === 'paused' || state.handoff === 'expired'">
      <h1 class="m-0 text-center text-2xl">
        {{
          state.handoff === 'expired'
            ? t('登录请求已过期', 'Sign-in request expired')
            : t('还没完成登录', 'Sign-in is unfinished')
        }}
      </h1>
      <p class="text-center text-balance">
        {{
          state.handoff === 'expired'
            ? t('请从 XAtom 重新开始登录。', 'Start again from XAtom.')
            : t('你可以回到刚才的页面，继续上一步。', 'Return to where you left off to continue.')
        }}
      </p>
      <AccountButton v-if="state.handoff === 'paused'" primary @click="state.handoff = 'active'">
        {{ t('继续上一步', 'Resume sign-in') }}
      </AccountButton>
      <AccountButton :primary="state.handoff === 'expired'" @click="start(state.scene)">
        {{ t('重新登录', 'Start again') }}
      </AccountButton>
    </template>
    <template v-else-if="page === 'wechat'">
      <h1 class="m-0 text-center text-2xl">{{ t('登录 XAtom', 'Sign in to XAtom') }}</h1>
      <p class="text-center text-balance">
        {{
          t(
            '前往 XBuilder 小程序确认账号，完成后回到 XAtom。',
            'Choose your account in the XBuilder mini program, then return to XAtom.'
          )
        }}
      </p>
      <AccountButton primary @click="go('choose')">{{ t('使用微信登录', 'Sign in with WeChat') }}</AccountButton>
    </template>
    <template v-else-if="page === 'ios' || page === 'android'">
      <h1 class="m-0 text-center text-2xl">{{ t('登录 XAtom', 'Sign in to XAtom') }}</h1>
      <p class="text-center text-balance">
        {{ t('用 XBuilder 账号登录，完成后回到 XAtom。', 'Use your XBuilder account, then return to XAtom.') }}
      </p>
      <div class="flex flex-col gap-4">
        <AccountButton primary @click="openAccount('system')">
          {{
            page === 'ios'
              ? t('在系统认证窗口登录', 'Use the system sign-in window')
              : t('在系统浏览器登录', 'Use the system browser')
          }}
        </AccountButton>
        <AccountButton @click="openAccount('app')">{{
          t('打开 XBuilder App 登录', 'Open the XBuilder app')
        }}</AccountButton>
      </div>
    </template>
    <template v-else-if="crossPlatform && result">
      <UIIcon v-if="page === 'done'" type="success" class="size-16 self-center text-success-main" />
      <h1 class="m-0 text-center text-2xl">
        {{
          page === 'done'
            ? inCaller
              ? t('已登录 XAtom', 'Signed in to XAtom')
              : t('已允许访问', 'Access granted')
            : title
        }}
      </h1>
      <p class="text-center text-balance">
        {{
          page === 'done'
            ? account.displayName + ' @' + account.username
            : t('这次没有登录 XAtom。', 'You didn’t sign in to XAtom.')
        }}
      </p>
      <p v-if="notice && page !== 'done'" class="text-center" role="status">{{ notice }}</p>
      <AccountButton v-if="!inCaller" primary @click="state.handoff = 'returned'">
        {{ t('返回 XAtom', 'Return to XAtom') }}
      </AccountButton>
      <AccountButton v-else-if="page !== 'done'" primary @click="start(state.scene)">
        {{ t('重新登录', 'Try again') }}
      </AccountButton>
    </template>
    <div v-else-if="authenticating" class="flex min-h-45 flex-col items-center justify-center gap-5" role="status">
      <UILoading />
      <p>
        {{
          t(spacingTextZh('正在跳转至' + label(authenticating) + '…'), 'Redirecting to ' + label(authenticating) + '…')
        }}
      </p>
    </div>
    <SignInMethods
      v-else-if="page === 'login'"
      :secondary="state.more"
      :last-method="state.lastMethod"
      :providers="providers"
      :domestic="domestic"
      @more="state.more = true"
      @back="goBack"
      @provider="(p) => chooseProvider(p.displayName)"
      @password="go('password')"
    />
    <CurrentAccount
      v-else-if="page === 'current'"
      :user="account"
      :switching="false"
      @continue="signIn(state.active)"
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
      <div v-if="error" class="flex flex-col gap-3">
        <p class="text-center text-balance text-danger-600" role="alert">{{ error }}</p>
        <AccountButton
          v-if="page !== 'proof' || providers.length"
          :sign-in="page === 'password'"
          @click="page === 'proof' ? retryVerification() : useAnother()"
        >
          {{
            page === 'proof' ? t('换一种方式验证', 'Verify another way') : t('换一种方式登录', 'Sign in another way')
          }}
        </AccountButton>
      </div>
    </template>
    <AccountConsent
      v-else-if="page === 'consent'"
      :first-party="!crossPlatform"
      :en="en"
      :app-name="appName"
      :app-logo="crossPlatform ? null : logo"
      :username="account.username"
      :name="account.displayName"
      :avatar-url="account.avatar"
      :permissions="permissions"
      :notice="consentNotice"
      :mode="grantMode"
      :allow-switch="!mini"
      @approve="approve"
      @decline="go(grantMode === 'covered' || (grantMode === 'first' && !crossPlatform) ? 'cancelled' : 'denied')"
      @switch-account="useAnother"
    />
    <AccountAssist
      v-else-if="page === 'assist'"
      v-model:stage="state.assistStage"
      v-model:code="state.assistCode"
      :en="en"
      :icon="icons.GitHub"
      @back="goBack"
      @confirm="verified(0)"
    />
    <template v-else>
      <UIIcon v-if="page === 'done'" type="success" class="size-16 self-center text-success-main" />
      <div class="text-center">
        <h1 class="m-0 text-2xl">{{ title }}</h1>
        <p v-if="page === 'verify'" class="mt-2 text-balance">{{ verificationHint }}</p>
        <p v-else-if="page === 'choose'" class="mt-2 text-balance">
          {{
            t(
              '「' + identityLabel + '」还没绑定 XBuilder 账号。',
              identityLabel + ' isn’t linked to an XBuilder account yet.'
            )
          }}
        </p>
        <p v-else-if="page === 'add'" class="mt-2 text-balance">@{{ account.username }}</p>
      </div>
      <p
        v-if="notice && page === 'manage'"
        role="status"
        class="rounded-md bg-success-100 p-3 text-center text-balance text-title"
      >
        {{ notice }}
      </p>
      <p v-if="error" role="alert" class="text-center text-balance text-danger-600">{{ error }}</p>
      <MethodOptions
        v-if="page === 'add' || page === 'verify'"
        :providers="providers"
        :secondary="otherMethods"
        :mode="page"
        @more="showOtherMethods"
        @back="goBack"
      >
        <template #default="{ provider }">
          <AccountButton @click="chooseProvider(provider.displayName)">
            <img :src="icons[provider.displayName]" class="size-5 shrink-0" alt="" />{{ label(provider.displayName) }}
          </AccountButton>
        </template>
        <template v-if="page === 'verify' && !mini" #password>
          <AccountButton :primary="!providers.length" @click="go('proof')">
            {{ t('密码验证', 'Verify with a password') }}
          </AccountButton>
        </template>
      </MethodOptions>
      <template v-else-if="page === 'choose' || page === 'create'">
        <div v-if="page === 'choose'" class="flex flex-col gap-3">
          <AccountButton v-if="state.active >= 0" primary @click="bindCurrent">
            {{ t('使用当前账号', 'Use current account') }} @{{ account.username }}
          </AccountButton>
          <UIButton
            type="neutral"
            size="large"
            class="h-auto w-full gap-3 px-3 py-4 text-left tablet:gap-4 tablet:px-5"
            @click="go('verify')"
          >
            <span
              class="grid size-9 shrink-0 place-items-center rounded-full bg-grey-100 text-primary-700 tablet:size-10"
            >
              <UIIcon type="gamepad" class="size-6" />
            </span>
            <span class="min-w-0 flex-1 text-xl text-title">
              {{
                state.active >= 0
                  ? t('使用其他账号', 'Use another account')
                  : t('继续以前的作品', 'Continue my projects')
              }}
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
            @click="go('create')"
          >
            <span
              class="grid size-9 shrink-0 place-items-center rounded-full bg-grey-100 text-primary-700 tablet:size-10"
            >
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
        <p v-else-if="state.active >= 0" class="text-center text-balance">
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
            :provider="label(pending.provider)"
            :icon="icons[pending.provider]"
            :en="en"
            :suggested-username="pending.nickname ? 'rowan' : 'builder_207'"
            :suggested-name="pending.nickname"
            :avatar-url="pending.avatar"
            :username-taken="(value) => state.accounts.some((a) => a.username.toLowerCase() === value)"
            @create="create"
          />
        </KeepAlive>
      </template>
      <AccountMethods
        v-else-if="page === 'manage'"
        :en="en"
        :methods="account.methods"
        :icons="icons"
        :username="account.username"
        :name="account.displayName"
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
        <div class="flex flex-col gap-3 rounded-md bg-grey-300 p-4">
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
          <div class="flex items-center gap-3 border-t border-grey-500 pt-3">
            <AccountAvatar :src="target.avatar" class="size-10" />
            <div class="min-w-0">
              <p>XBuilder</p>
              {{ target.displayName }} @{{ target.username }}
            </div>
          </div>
        </div>
        <p v-if="state.active >= 0 && state.active !== state.target" class="text-center text-balance">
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
              managing
                ? spacingTextZh('用' + label(pending.provider) + '登录也能看到以前的作品。')
                : '取消登录不会移除已添加的登录方式。',
              managing
                ? 'You’ll see the same projects with either sign-in method.'
                : 'This method stays linked even if you cancel sign-in next.'
            )
          }}
        </p>
        <AccountButton primary @click="link">{{
          t(spacingTextZh('确认添加' + label(pending.provider)), 'Link ' + label(pending.provider))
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
                  : t(
                      spacingTextZh('刚刚通过' + label(pending.provider) + '验证'),
                      'Verified with ' + label(pending.provider)
                    )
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
          <AccountButton primary @click="signIn(state.active)"
            >{{ t('继续使用', 'Continue as') }} @{{ account.username }}</AccountButton
          >
          <AccountButton @click="signIn(state.candidate, pending.provider)"
            >{{ t('切换到', 'Switch to') }} @{{ candidate.username }}</AccountButton
          >
        </div>
      </template>
      <template v-else-if="page === 'wait'">
        <UILoading class="h-8" />
        <p class="text-center text-balance">
          {{ t('请在微信中完成验证，然后回到这里。', 'Complete verification in WeChat, then return here.') }}
        </p>
        <AccountButton primary @click="signIn(0)">{{ t('检查验证结果', 'Check result') }}</AccountButton>
      </template>
      <template v-else-if="page === 'proofExpired'">
        <p class="text-center text-balance">
          {{
            t(
              '请重新验证 @' + target?.username + '，再继续绑定。',
              'Verify @' + target?.username + ' again to finish linking.'
            )
          }}
        </p>
        <AccountButton primary @click="go('verify')">{{ t('重新验证', 'Verify again') }}</AccountButton>
      </template>
      <template v-else-if="page === 'expired' || page === 'invalid' || page === 'offline'">
        <p class="text-center text-balance">
          {{
            page === 'offline'
              ? t('请检查网络连接后重试。', 'Check your connection and try again.')
              : t('请重新登录。', 'Please sign in again.')
          }}
        </p>
        <AccountButton primary @click="page === 'offline' ? go('choose') : start('login')">
          {{ page === 'offline' ? t('重试', 'Retry') : t('重新登录', 'Sign in again') }}
        </AccountButton>
      </template>
      <template v-else>
        <div v-if="page === 'done'" class="text-center">
          <p class="text-xl">{{ account.displayName }}</p>
          <p class="text-sm">@{{ account.username }}</p>
        </div>
        <p v-else class="text-center">
          {{
            grantMode === 'covered' || grantMode === 'expanded'
              ? t(
                  '这次没有登录 ' + appName + '，原来的权限仍然有效。',
                  'You didn’t sign in to ' + appName + '. Existing permissions are unchanged.'
                )
              : t(
                  '这次没有登录 ' + appName + '，也没有授予新权限。',
                  'You didn’t sign in to ' + appName + ' or grant new permissions.'
                )
          }}
        </p>
        <p v-if="notice && page !== 'done'" class="text-center" role="status">{{ notice }}</p>
        <div class="flex flex-col gap-5">
          <AccountButton v-if="onlinePreview" primary @click="returnToBuilder">
            {{ projectPath ? t('返回作品', 'Back to project') : t('返回 XBuilder', 'Return to XBuilder') }}
          </AccountButton>
          <AccountButton v-if="page !== 'done'" @click="useAnother">
            {{ t('重新登录', 'Try signing in again') }}
          </AccountButton>
          <AccountButton v-else-if="state.active >= 0" @click="go('manage')">
            {{ t('管理登录方式', 'Manage sign-in methods') }}
          </AccountButton>
        </div>
      </template>
    </template>

    <template v-if="review" #footer>
      <footer class="flex flex-wrap items-center justify-center gap-3 p-4 text-sm text-grey-900 tablet:py-2">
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
          class="link-boring min-h-8 cursor-pointer border-none bg-transparent p-0 text-base not-hover:not-active:text-text"
          @click="start('login')"
        >
          {{ t('重置', 'Reset') }}
        </button>
        <button
          v-if="page === 'done' && !crossPlatform"
          type="button"
          class="link-boring min-h-8 cursor-pointer border-none bg-transparent p-0 text-base not-hover:not-active:text-text"
          @click="go('current')"
        >
          {{ t('模拟再次登录', 'Simulate next sign-in') }}
        </button>
        <template v-if="crossPlatform">
          <UIButton
            v-if="!inCaller && page !== 'wechat' && (mini || state.route)"
            type="white"
            size="medium"
            @click="pauseSignIn"
          >
            {{ t('模拟中断', 'Simulate interruption') }}
          </UIButton>
          <UIButton
            v-if="state.handoff === 'paused' && !result"
            type="white"
            size="medium"
            @click="state.handoff = 'expired'"
          >
            {{ t('模拟过期', 'Simulate expiry') }}
          </UIButton>
          <UIButton
            v-if="state.route || (mini && page !== 'wechat')"
            type="white"
            size="medium"
            @click="start('platforms')"
            >{{ t('切换平台', 'Change platform') }}</UIButton
          >
        </template>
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
