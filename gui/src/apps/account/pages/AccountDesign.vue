<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'

import AccountButton from '@/components/account/AccountButton.vue'
import type { IdentityProvider, PasswordSignInPayload } from '@/apis/account'
import { canRemove } from '@/components/account/account-method'
import AccountConsent from '@/components/account/AccountConsent.vue'
import AccountMethods from '@/components/account/AccountMethods.vue'
import AccountRemove from '@/components/account/AccountRemove.vue'
import AccountLayout from '@/components/account/sign-in/AccountLayout.vue'
import CurrentAccount from '@/components/account/sign-in/CurrentAccount.vue'
import MethodOptions from '@/components/account/sign-in/MethodOptions.vue'
import SignInMethods from '@/components/account/sign-in/SignInMethods.vue'
import passwordIcon from '@/components/account/sign-in/password-section/user.svg'
import PasswordForm from '@/components/account/sign-in/password-section/PasswordForm.vue'
import { providerIcons, signInProviders } from '@/components/account/sign-in/provider-button/provider'
import logo from '@/components/account/sign-in/logo.svg'
import { UIIcon, UILoading, UISelect, UISelectOption } from '@/components/ui'
import { useI18n } from '@/utils/i18n'
import { spacingTextZh } from '@/utils/utils'

import { savePreviewUser } from '../preview-user'
import { firstStep, initialState, sceneKeys, scenes, type Scene, type Step } from './account-preview'
import { identity, previewProviders } from './account-fixtures'
import AccountChoice from './AccountChoice.vue'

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
  if (page.value === 'done') {
    const { displayName, avatar } = account.value
    savePreviewUser({ displayName, avatar, lang: i18n.lang.value })
  }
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
// Remember the last successful method independently of the simulated community profile.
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
const otherMethods = computed(() => page.value === 'add' && state.value.otherMethods)
const reviewScene = computed(() => {
  if (otherLogin.value) return 'other'
  const scene = state.value.scene
  return firstStep(scene) === page.value ? scene : page.value
})
const account = computed(() => state.value.accounts[Math.max(0, state.value.active)])
const target = computed(() => state.value.accounts[state.value.target])
const candidate = computed(() => state.value.accounts[state.value.candidate])
const pending = computed(() => state.value.pending)
const identityLabel = computed(() => {
  const { provider, nickname, boundAt } = pending.value
  return [label(provider), nickname || boundAt].filter(Boolean).join(' · ')
})
const canReselect = computed(() => state.value.purpose === 'login')
const verificationHint = computed(() => {
  if (!target.value) return null
  const username = '@' + target.value.username
  const name = identityLabel.value
  if (state.value.purpose === 'remove')
    return t(
      '请先验证 ' + username + '，再移除“' + name + '”。',
      'Verify ' + username + ' before removing ' + name + '.'
    )
  return t('请先验证 ' + username + '，再添加“' + name + '”。', 'Verify ' + username + ' before linking ' + name + '.')
})
const managing = computed(() => state.value.purpose !== 'login')
const appName = 'XBuilder'
const providers = computed(() => {
  const choices = signInProviders(previewProviders, domestic).filter((p) => {
    if (state.value.scene === 'disabled' && p.name === 'github') return false
    if (!['verify', 'proof'].includes(page.value)) return true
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
      label:
        state.value.scene === 'expanded'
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
const createdPaused = computed(() => page.value === 'cancelled' && state.value.notice === 'created')
const lastProvider = computed(() => previewProviders.find((p) => p.name === state.value.lastMethod))
const title = computed(() => {
  if (createdPaused.value) return t('账号已创建', 'Account created')
  if (otherMethods.value) return t('其他登录方式', 'Other sign-in options')
  if (page.value === 'verify' && target.value) return t('验证账号', 'Verify your account')
  if (page.value === 'link')
    return t(
      spacingTextZh('要添加' + label(pending.value.provider) + '登录方式吗？'),
      'Add ' + label(pending.value.provider) + ' as a sign-in method?'
    )
  return scenes[page.value][en.value ? 1 : 0]
})
const notice = computed(() => {
  const provider = label(pending.value.provider)
  switch (state.value.notice) {
    case 'created':
      return t('账号已创建。', 'Account created.')
    case 'linked':
      return t(spacingTextZh('已添加' + provider + '登录方式。'), provider + ' sign-in added.')
    case 'removed':
      return t('已移除“' + identityLabel.value + '”。', identityLabel.value + ' removed.')
    case 'already':
      return t(spacingTextZh('这个' + provider + '账号已添加。'), 'This ' + provider + ' account is already linked.')
    default:
      return null
  }
})
const consentNotice = computed(() => {
  if (state.value.notice === 'same') {
    const method = label(state.value.verifiedWith)
    return t(
      spacingTextZh('用' + method + '登录的也是') + ' ' + account.value.displayName + '。',
      method + ' also signs you in as ' + account.value.displayName + '.'
    )
  }
  if (state.value.notice === 'created')
    return t('账号已创建，取消登录也不会删除账号。', 'Your new account will stay even if you cancel sign-in.')
  if (state.value.notice === 'linked') {
    const provider = label(pending.value.provider)
    return t(
      spacingTextZh('已添加' + provider + '登录方式，取消登录也会保留。'),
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
        spacingTextZh('这个' + label(pending.value.provider) + '账号已关联其他 XBuilder 账号。请换个账号或登录方式。'),
        'This ' +
          label(pending.value.provider) +
          ' account is linked to another XBuilder account. Try a different account or sign-in method.'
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
      return 'login'
    case 'choose':
      return 'login'
    case 'create':
      return 'choose'
    case 'verify':
      return state.value.purpose === 'add' ? 'add' : managing.value ? 'manage' : 'choose'
    case 'link':
      return state.value.recovered ? 'done' : 'verify'
    case 'proof':
    case 'remove':
      return 'verify'
    case 'add':
      return 'manage'
    default:
      return null
  }
})
const cancelLabel = computed(() => {
  if (page.value === 'link' && state.value.recovered) return null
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
      'wait'
    ].includes(page.value)
  )
    return t('取消登录', 'Cancel sign-in')
  return null
})

// Only reversible steps belong to the browser's Back stack. New scenarios and completed
// actions start a fresh trail so going back cannot undo a link, removal or sign-out.
let trail = snapshot?.trail ?? Date.now()
let depth = snapshot?.depth ?? 0
let restoring = false
const screen = computed(() => (otherMethods.value ? 'otherMethods' : reviewScene.value))
watch(
  [state, i18n.lang, screen],
  ([data, lang, current], [, , previous]) => {
    const url = new URL(location.href)
    if (reviewScene.value === 'login') url.searchParams.delete('scene')
    else url.searchParams.set('scene', reviewScene.value)
    if (lang === 'en' || url.searchParams.has('lang')) url.searchParams.set('lang', lang)
    const changed = previous != null && current !== previous && !restoring
    const push = changed && (otherLogin.value || otherMethods.value || back.value != null)
    if (push) depth++
    else if (changed) {
      trail++
      depth = 0
    }
    restoring = false
    const accountPreview = { state: JSON.parse(JSON.stringify(data)), lang, depth, trail }
    const entry = { ...history.state, accountPreview }
    const href = onlinePreview ? url : null
    if (push) history.pushState(entry, '', href)
    else history.replaceState(entry, '', href)
  },
  { deep: true, immediate: true }
)
function restoreStep(event: PopStateEvent) {
  const saved = event.state?.accountPreview
  if (!saved) return
  stopPreview()
  if (saved.trail !== trail) {
    // Keep the current result on refresh even if this tab has no earlier document.
    state.value = { ...state.value }
    history.go(-saved.depth - 1)
    return
  }
  restoring = true
  depth = saved.depth
  state.value = saved.state
}
window.addEventListener('popstate', restoreStep)
onBeforeUnmount(() => window.removeEventListener('popstate', restoreStep))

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
  trail++
  depth = 0
  restoring = true
  state.value = initialState(scene)
}
function go(step: Step) {
  stopPreview()
  const s = state.value
  if (!(step === 'proof' || (step === 'verify' && s.step === 'proof'))) s.otherMethods = false
  if (!['consent', 'done', 'link'].includes(step)) s.recovered = false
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
    if (page.value !== 'add') return
  }
  if (page.value === 'link' && canReselect.value && !state.value.recovered) {
    retryVerification()
    return
  }
  if (depth > 0) {
    history.back()
    return
  }
  // A direct scene link has no previous entry. Replace it instead of pushing a reverse path.
  restoring = true
  if (otherLogin.value) state.value.more = false
  else if (otherMethods.value) {
    state.value.otherMethods = false
    state.value.issue = null
  } else if (back.value) go(back.value)
}

function retryVerification() {
  if (page.value === 'consent') state.value.active = -1
  if (canReselect.value) state.value.target = -1
  state.value.otherMethods = false
  go('verify')
}

function cancel() {
  go(managing.value ? 'manage' : 'cancelled')
}

function finishSignIn() {
  go('done')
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
  savePreviewUser(null)
  state.value.active = -1
  state.value.lastMethod = ''
  useAnother()
}
function restartLogin() {
  state.value.active = -1
  useAnother()
}
function useAnother() {
  state.value.more = false
  go('login')
}
function addStatus(provider: string) {
  if (page.value !== 'add') return null
  const count = account.value.methods.filter((m) => m.provider === provider).length
  if (!count) return null
  return provider === 'GitHub' && count === 1 ? 'another' : 'linked'
}
function chooseProvider(provider: string) {
  if (authenticating.value) return
  state.value.issue = null
  state.value.notice = null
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
    verified(index, provider)
    return
  }
  if (page.value === 'add') {
    const existing = account.value.methods.filter((m) => m.provider === provider)
    if (owner >= 0 && owner !== s.active && !existing.length) {
      s.pending = identity(provider, 'occupied', null, '')
      s.issue = 'occupied'
      return
    }
    if (addStatus(provider) === 'linked') {
      s.pending = existing[0]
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
  } else selectAccount(owner, provider)
}
function selectAccount(owner: number, provider: string) {
  const s = state.value
  s.verifiedWith = provider
  if (s.active >= 0 && owner !== s.active) {
    s.candidate = owner
    go('switch')
  } else {
    if (owner === s.active && provider !== 'password') s.notice = 'same'
    signIn(owner, provider)
  }
}
function verified(index: number, method: string) {
  state.value.verifiedWith = method
  state.value.target = index
  if (canReselect.value) {
    state.value.recovered = true
    signIn(index, method)
  } else go(state.value.purpose === 'remove' ? 'remove' : 'link')
}
function submitPassword({ username, password }: PasswordSignInPayload) {
  const index = state.value.accounts.findIndex((a) => a.username.toLowerCase() === username.toLowerCase())
  if (index < 0 || password !== 'demo' || (page.value === 'proof' && target.value && index !== state.value.target)) {
    state.value.issue = 'password'
    return
  }
  if (page.value === 'proof') verified(index, 'password')
  else selectAccount(index, 'password')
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
  if (state.value.recovered) {
    state.value.recovered = false
    go('done')
  } else if (managing.value) go('manage')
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
    :step="authenticating && page !== 'add' ? 'redirect' : otherLogin ? 'other' : otherMethods ? 'otherMethods' : page"
    :hide-illustration="page !== 'login' || otherLogin || !!authenticating"
    :management="page === 'manage' || managing"
    :back="!!authenticating || (!otherLogin && !otherMethods && back != null)"
    :back-label="
      page === 'link' && canReselect && !state.recovered && !authenticating
        ? t('换一个 XBuilder 账号', 'Choose another XBuilder account')
        : undefined
    "
    :cancel-label="cancelLabel"
    @back="goBack"
    @cancel="cancel"
  >
    <div
      v-if="authenticating && page !== 'add'"
      class="flex min-h-45 flex-col items-center justify-center gap-5"
      role="status"
    >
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
      <PasswordForm
        :is-submitting="false"
        :retry-after="null"
        :verify="page === 'proof' && !!target"
        :target-username="page === 'proof' ? target?.username ?? null : null"
        @submit="submitPassword"
        @edit="state.issue = null"
      >
        <template #feedback>
          <p v-if="error" class="text-center text-balance text-danger-600" role="alert">{{ error }}</p>
          <p v-if="page === 'password' && lastProvider" class="text-center text-sm">
            {{
              t(
                spacingTextZh('上次使用' + label(lastProvider.displayName) + '登录'),
                'Last used: ' + label(lastProvider.displayName)
              )
            }}
          </p>
        </template>
      </PasswordForm>
      <div v-if="error" class="flex flex-col gap-3">
        <AccountButton
          v-if="page !== 'proof' || providers.length"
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
      first-party
      :en="en"
      :app-name="appName"
      :app-logo="logo"
      :username="account.username"
      :name="account.displayName"
      :avatar-url="account.avatar"
      :permissions="permissions"
      :notice="consentNotice"
      :mode="grantMode"
      allow-switch
      @approve="approve"
      @decline="go(grantMode !== 'expanded' ? 'cancelled' : 'denied')"
      @switch-account="state.recovered ? retryVerification() : useAnother()"
    />
    <template v-else>
      <UIIcon v-if="page === 'done'" type="success" class="size-16 self-center text-success-main" />
      <div class="text-center">
        <h1 class="m-0 text-2xl">{{ title }}</h1>
        <p v-if="page === 'create'" class="mt-2 flex items-center justify-center gap-2">
          <img :src="icons[pending.provider]" class="size-5 shrink-0" alt="" />
          {{
            t(
              spacingTextZh('创建后可用' + label(pending.provider) + '登录。'),
              'You can sign in with ' + label(pending.provider) + '.'
            )
          }}
        </p>
        <p v-else-if="page === 'verify' && verificationHint" class="mt-2 text-balance">{{ verificationHint }}</p>
        <p v-else-if="page === 'choose'" class="mt-2 text-balance">
          {{
            t(
              '“' + identityLabel + '”还没有关联 XBuilder 账号。',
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
      <p v-else-if="page === 'add' && notice" role="status" class="text-center text-balance">{{ notice }}</p>
      <MethodOptions
        v-if="page === 'add' || page === 'verify'"
        :providers="providers"
        :secondary="otherMethods"
        :mode="page"
        :disabled="!!authenticating"
        @more="showOtherMethods"
        @back="goBack"
      >
        <template #default="{ provider }">
          <AccountButton
            :disabled="!!authenticating || addStatus(provider.displayName) === 'linked'"
            class="disabled:cursor-default"
            @click="chooseProvider(provider.displayName)"
          >
            <template v-if="authenticating === provider.displayName">
              <UIIcon type="loading" class="size-6 shrink-0" aria-hidden="true" />
              <span role="status">{{
                t(spacingTextZh('正在验证' + label(authenticating) + '…'), 'Verifying ' + label(authenticating) + '…')
              }}</span>
            </template>
            <template v-else>
              <img :src="icons[provider.displayName]" class="size-6 shrink-0" alt="" />
              {{
                addStatus(provider.displayName) === 'another'
                  ? t('添加另一个 GitHub 账号', 'Add another GitHub account')
                  : label(provider.displayName)
              }}
              <span v-if="addStatus(provider.displayName) === 'linked'" class="text-sm text-grey-900">{{
                t('已添加', 'Added')
              }}</span>
            </template>
          </AccountButton>
        </template>
        <template v-if="page === 'verify'" #password>
          <AccountButton :primary="!providers.length" @click="go('proof')">
            <img
              :src="passwordIcon"
              alt=""
              class="size-6 shrink-0"
              :class="{ 'brightness-0 invert': !providers.length }"
            />
            {{ target ? t('密码验证', 'Verify with a password') : t('使用密码登录', 'Sign in with a password') }}
          </AccountButton>
        </template>
      </MethodOptions>
      <AccountChoice
        v-else-if="page === 'choose' || page === 'create' || page === 'link' || page === 'switch'"
        :page="page"
        :en="en"
        :signed-in="state.active >= 0"
        :verified-with="managing || state.recovered ? '' : label(state.verifiedWith)"
        :account="account"
        :accounts="state.accounts"
        :candidate="candidate"
        :target="target"
        :pending="pending"
        :provider="
          page === 'switch' && state.verifiedWith
            ? state.verifiedWith === 'password'
              ? t('密码', 'Password')
              : label(state.verifiedWith)
            : label(pending.provider)
        "
        :icon="icons[pending.provider]"
        @bind-current="bindCurrent"
        @verify="go('verify')"
        @register="go('create')"
        @create="create"
        @link="link"
        @skip-link="signIn(state.target, state.verifiedWith)"
        @keep="signIn(state.active)"
        @switch-account="signIn(state.candidate, state.verifiedWith || pending.provider)"
      />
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
              '请重新验证 @' + target?.username + '，再添加登录方式。',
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
        <dl v-if="page === 'done'" class="m-0 flex flex-wrap justify-center gap-x-5 gap-y-2">
          <div class="flex min-w-0 items-baseline gap-2">
            <dt class="shrink-0 text-sm">{{ t('昵称', 'Display name') }}</dt>
            <dd class="m-0 min-w-0 wrap-anywhere text-title">{{ account.displayName }}</dd>
          </div>
          <div class="flex min-w-0 items-baseline gap-2">
            <dt class="shrink-0 text-sm">{{ t('用户名', 'Username') }}</dt>
            <dd class="m-0 min-w-0 wrap-anywhere text-title">@{{ account.username }}</dd>
          </div>
        </dl>
        <p v-else-if="createdPaused" class="text-center text-balance">
          {{
            t(
              '这次没有登录 XBuilder。' + spacingTextZh('下次可以用' + label(pending.provider) + '登录。'),
              'You haven’t signed in to XBuilder. Next time, use ' + label(pending.provider) + '.'
            )
          }}
        </p>
        <p v-else class="text-center text-balance">
          {{
            grantMode === 'covered' || grantMode === 'expanded'
              ? t(
                  '这次没有登录 ' + appName + '，原来的权限仍然有效。',
                  'You didn’t sign in to ' + appName + '. Existing permissions are unchanged.'
                )
              : t('这次没有登录 ' + appName + '。', 'You didn’t sign in to ' + appName + ' or grant new permissions.')
          }}
        </p>
        <p v-if="notice && !createdPaused && state.notice === 'linked'" class="text-center" role="status">
          {{ notice }}
        </p>
        <div class="flex flex-col gap-5">
          <AccountButton v-if="createdPaused" primary @click="go('consent')">{{
            t('继续登录', 'Continue sign-in')
          }}</AccountButton>
          <AccountButton v-if="onlinePreview" :primary="!createdPaused" @click="returnToBuilder">
            {{ projectPath ? t('返回作品', 'Back to project') : t('返回 XBuilder', 'Return to XBuilder') }}
          </AccountButton>
          <AccountButton v-if="page !== 'done' && !createdPaused" @click="restartLogin">
            {{ t('重新登录', 'Try signing in again') }}
          </AccountButton>
          <AccountButton v-if="page === 'done' && state.recovered" @click="go('link')">{{
            t(
              spacingTextZh('添加' + label(pending.provider) + '登录方式'),
              'Add ' + label(pending.provider) + ' sign-in'
            )
          }}</AccountButton>
          <AccountButton v-if="page === 'done' && state.active >= 0" @click="go('manage')">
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
            class="w-40 tablet:w-52"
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
          v-if="page === 'done'"
          type="button"
          class="link-boring min-h-8 cursor-pointer border-none bg-transparent p-0 text-base not-hover:not-active:text-text"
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
