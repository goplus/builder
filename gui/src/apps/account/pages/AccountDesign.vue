<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'

import AccountButton from '@/components/account/AccountButton.vue'
import type { IdentityProvider, PasswordSignInPayload } from '@/apis/account'
import { canRemove, type AccountMethod } from '@/components/account/account-method'
import AccountConsent from '@/components/account/AccountConsent.vue'
import AccountMethods from '@/components/account/AccountMethods.vue'
import AccountRemove from '@/components/account/AccountRemove.vue'
import AccountSection from '@/components/account/AccountSection.vue'
import AccountMethodIdentity from '@/components/account/AccountMethodIdentity.vue'
import AccountSummary from '@/components/account/AccountSummary.vue'
import AccountAvatar from '@/components/account/sign-in/AccountAvatar.vue'
import AccountBack from '@/components/account/sign-in/AccountBack.vue'
import AccountNavButton from '@/components/account/sign-in/AccountNavButton.vue'
import AccountLayout from '@/components/account/sign-in/AccountLayout.vue'
import CurrentAccount from '@/components/account/sign-in/CurrentAccount.vue'
import MethodOptions from '@/components/account/sign-in/MethodOptions.vue'
import SignInMethods from '@/components/account/sign-in/SignInMethods.vue'
import logo from '@/components/account/sign-in/logo.svg'
import passwordIcon from '@/components/account/sign-in/password-section/user.svg'
import PasswordForm from '@/components/account/sign-in/password-section/PasswordForm.vue'
import SignInProvider from '@/components/account/sign-in/provider-button/SignInProvider.vue'
import { providerIcons } from '@/components/account/sign-in/provider-button/provider'
import { UIButton, UIDropdown, UIIcon, UIMenu, UIMenuItem, UILoading, UISelect, UISelectOption } from '@/components/ui'
import { useI18n } from '@/utils/i18n'
import { spacingTextZh } from '@/utils/utils'

import appleLogo from './apple.svg'
import googleLogo from './google.svg'
import xcanvasLogo from './xcanvas.svg'
import AccountAlert from '@/components/account/AccountAlert.vue'
import AccountResult from './AccountResult.vue'
import { savePreviewUser } from '../preview-user'
import { feedback, recovery } from './account-feedback'
import { reviewGroups } from './account-review'
import { firstStep, initialState, sceneKeys, scenes, type Scene, type Step } from './account-preview'
import { exampleAccounts, identity, previewAvatar, previewProviders, wechatIdentities } from './account-fixtures'
import AccountChoice from './AccountChoice.vue'
import AccountChoiceButton from './AccountChoiceButton.vue'

const params = new URLSearchParams(location.search)
const appName = ['xcanvas', 'xatom'].includes(params.get('app') ?? '') ? 'XCanvas' : 'XBuilder'
const appPages: Scene[] = ['login', 'current', 'password']
const review = import.meta.env.PROD || params.get('review') === '1'
const appLogo = appName === 'XCanvas' ? xcanvasLogo : logo
const onlinePreview = location.protocol !== 'file:'
const fromHome = onlinePreview && import.meta.env.PROD && params.get('from') === 'home'
// Only return to a public project that launched this preview. Never accept a callback URL from the query.
const source = document.referrer ? new URL(document.referrer) : null
const projectPath =
  appName === 'XBuilder' &&
  import.meta.env.PROD &&
  params.get('from') === 'project' &&
  source?.origin === location.origin &&
  /^\/project\/[^/]+\/[^/]+\/?$/.test(source.pathname)
    ? source.pathname
    : null
const launchedFromBuilder = appName === 'XBuilder' && (fromHome || projectPath != null)
function returnToApp(signedIn = false) {
  if (appName === 'XCanvas' || !onlinePreview) {
    go('login')
    state.value.returnedToApp = true
    if (!signedIn) state.value.active = -1
    return
  }
  if (signedIn) {
    const { displayName, avatar } = account.value
    savePreviewUser({ displayName, avatar, lang: i18n.lang.value })
  }
  location.replace(projectPath ?? '/')
}
const initial = params.get('scene') as Scene
const i18n = useI18n()
const en = computed(() => i18n.lang.value === 'en')
const t = (zh: string, english: string) => (en.value ? english : zh)
const sceneLabel = (scene: keyof typeof scenes) => scenes[scene][en.value ? 1 : 0].replace('{app}', appName)
const label = (provider: string) => (provider === '微信' ? t('微信', 'WeChat') : provider)
const icons: Record<string, string> = {
  ...Object.fromEntries(previewProviders.map((p) => [p.displayName, providerIcons[p.name].color])),
  Google: googleLogo,
  Apple: appleLogo
}

// Restore this tab's review data only. Unsubmitted fields and passwords never enter the snapshot.
const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | null
const snapshot = navigation?.type === 'navigate' ? null : history.state?.accountPreview
const state = ref<ReturnType<typeof initialState>>(
  snapshot?.state && sceneKeys.includes(snapshot.state.step)
    ? snapshot.state
    : initialState(sceneKeys.includes(initial) ? initial : 'login')
)
// Refresh demo profiles saved before the preview had account photos.
function restoreProfiles(data: ReturnType<typeof initialState>) {
  const { main, alex } = exampleAccounts()
  for (const user of data.accounts) {
    const profile = [main, alex].find((item) => item.username === user.username)
    if (profile && !user.avatar) {
      user.avatar = profile.avatar
      user.displayName = profile.displayName
    }
  }
  for (const method of [...data.accounts.flatMap((user) => user.methods), data.pending]) {
    if (method.nickname && !method.avatar) method.avatar = previewAvatar(method.id, method.provider)
    if (method.id === 'wx3') method.nickname = alex.displayName
  }
}
if (snapshot?.state) {
  restoreProfiles(state.value)
  if (state.value.scene === 'targetChoice' && state.value.step === 'choose' && state.value.target >= 0) {
    state.value.step = 'targetChoice'
    state.value.target = -1
  }
}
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
const progressChanged = computed(() => state.value.scene === 'H01-16' || state.value.scene === 'H01-16-guest')
const sceneId = computed<Scene>(() => {
  if (progressChanged.value) return state.value.active >= 0 ? 'H01-16' : 'H01-16-guest'
  return state.value.scene
})
const page = computed(() => (progressChanged.value ? firstStep(sceneId.value) : state.value.step))
// Only the review prototype uses language as a stand-in for region.
const regionalProviders = computed(() =>
  previewProviders.filter((p) => p.enabled && ['wechat', 'qq'].includes(p.name) !== en.value)
)
const apple = computed(() => regionalProviders.value.find((p) => p.name === 'apple'))
const hint = computed(() => feedback[sceneId.value]?.[en.value ? 1 : 0])
const hintType = computed(() =>
  ['H01-05', 'H05-07', 'H05-08', 'H07-08', 'H07-18'].includes(sceneId.value) ? 'error' : 'info'
)
const result = computed(() => recovery[sceneId.value])
const initialValues = computed(() => {
  const scene = sceneId.value
  if (!['H01-09', 'H01-10', 'H01-12', 'H01-13', 'H07-10', 'H07-15'].includes(scene)) return undefined
  return { username: scene === 'H01-10' ? 'alex_c' : 'lin_jia', password: 'demo', visible: scene === 'H01-12' }
})
const homeProviders = computed(() =>
  sceneId.value === 'H01-04'
    ? previewProviders.filter((p) => ['github', 'google'].includes(p.name))
    : regionalProviders.value.filter((p) => p.name !== 'apple')
)
const picking = computed(() => state.value.pickingProvider)
const identityChoices = computed(() => {
  const provider = picking.value
  const methods = state.value.accounts.flatMap((user) => user.methods.filter((m) => m.provider === provider))
  if (provider === '微信') {
    for (const method of wechatIdentities) {
      if (!methods.some((m) => m.id === method.id)) methods.push(method)
    }
  }
  const choices = methods.map((method) => ({
    method,
    owner: state.value.accounts.findIndex((user) => user.methods.some((m) => m.id === method.id))
  }))
  if (!choices.some((choice) => choice.owner < 0)) {
    let n = methods.length + 1
    while (methods.some((m) => m.id === provider + n)) n++
    const method = identity(provider, provider + n, (en.value ? 'Rowan' : '小林') + n, '2026-12-19')
    choices.push({ method, owner: -1 })
  }
  return choices
})
const target = computed(() => state.value.accounts[state.value.target])
const reviewScene = computed<Scene>(() => {
  const scene = sceneId.value
  if ((scene.startsWith('H') || scene === 'proofExpired') && firstStep(scene) === page.value) return scene
  if (page.value === 'verify' && target.value) {
    return state.value.purpose === 'remove'
      ? 'verifyRemove'
      : state.value.purpose === 'add'
        ? 'verifyAdd'
        : 'verifyCurrent'
  }
  if (page.value === 'link' && scene !== 'resume') {
    if (state.value.purpose === 'add') return 'linkCurrent'
    if (state.value.active >= 0 && state.value.target !== state.value.active) return 'linkSwitch'
    return 'link'
  }
  if (page.value === 'manage' && state.value.notice === 'already') return 'already'
  if (page.value === 'add' && state.value.issue === 'occupied') return 'occupied'
  return firstStep(scene) === page.value ? scene : page.value
})
const reviewGroup = computed(() =>
  reviewGroups.find((group) => group.states.some((item) => item.scene === reviewScene.value))
)
function selectGroup(code: string | null) {
  const scene = reviewGroups.find((group) => group.code === code)?.states[0]?.scene
  if (scene) start(scene)
}
const account = computed(() => state.value.accounts[Math.max(0, state.value.active)])
// Older preview history entries only stored the account index.
const accountId = computed(() => account.value.id ?? String(10001 + state.value.active))
const candidate = computed(() => state.value.accounts[state.value.candidate])
const pending = computed(() => state.value.pending)
const switchProvider = computed(() => state.value.verifiedWith || (en.value ? 'Google' : '微信'))
const identityLabel = computed(() => {
  const { provider, nickname, boundAt } = pending.value
  return [label(provider), nickname || boundAt].filter(Boolean).join(' · ')
})
const canReselect = computed(() => state.value.purpose === 'login')
const verificationHint = computed(() => {
  const name = identityLabel.value
  return state.value.purpose === 'remove'
    ? t(spacingTextZh('验证后即可解绑' + name + '。'), 'Verify your account to unlink ' + name + '.')
    : t(spacingTextZh('验证后即可绑定' + name + '。'), 'Verify your account to link ' + name + '.')
})
const managing = computed(() => state.value.purpose !== 'login')
const providers = computed(() => {
  const choices = regionalProviders.value.filter((p) => {
    if (state.value.scene === 'disabled' && p.name === 'github') return false
    if (!['verify', 'proof'].includes(page.value)) return true
    if (!target.value) return true
    return target.value.methods.some((m) => m.enabled && m.provider === p.displayName)
  })
  if (page.value === 'add') {
    const linked = (p: IdentityProvider) => account.value.methods.some((m) => m.provider === p.displayName)
    choices.sort((a, b) => Number(linked(a)) - Number(linked(b)))
  }
  return choices
})
const passwordLabel = computed(() => t(target.value ? '密码验证' : '使用密码验证', 'Verify with a password'))
const grantMode = computed(() => {
  if (account.value.grant === 'none') return 'first'
  if (state.value.scene === 'expanded' && account.value.grant === 'read') return 'expanded'
  return 'covered'
})
const profileOnly = computed(() => state.value.scene !== 'expanded')
const permissions = computed(() => {
  const list = [
    {
      label: profileOnly.value
        ? t('你的 XBuilder 账号昵称和头像', 'Your XBuilder Account display name and profile picture')
        : t('查看你的 XBuilder 账号资料', 'View your XBuilder Account profile'),
      added: false
    }
  ]
  if (!profileOnly.value)
    list.push({ label: t('修改你的昵称和头像', 'Change your name and picture'), added: grantMode.value === 'expanded' })
  return list
})
const createdPaused = computed(() => page.value === 'cancelled' && state.value.notice === 'created')
const lastProvider = computed(() => previewProviders.find((p) => p.name === state.value.lastMethod))
const title = computed(() => {
  if (createdPaused.value) return t('账号已创建', 'Account created')
  if (page.value === 'link')
    return t(
      spacingTextZh('要绑定' + label(pending.value.provider) + '账号吗？'),
      'Link this ' + label(pending.value.provider) + ' account?'
    )
  if (page.value === 'targetChoice')
    return spacingTextZh(sceneLabel(page.value).replace('{provider}', label(pending.value.provider)))
  return sceneLabel(page.value)
})
const notice = computed(() => {
  const provider = label(pending.value.provider)
  switch (state.value.notice) {
    case 'created':
      return t('账号已创建。', 'Account created.')
    case 'linked':
      return t(spacingTextZh('已绑定' + provider + '账号。'), provider + ' account linked.')
    case 'removed':
      return t(spacingTextZh('已解绑' + identityLabel.value + '。'), identityLabel.value + ' unlinked.')
    case 'already': {
      const name = pending.value.nickname ? ' ' + pending.value.nickname : ''
      return t(
        spacingTextZh(provider + '账号' + name + '已绑定当前 XBuilder 账号，无需重复绑定。'),
        'The ' + provider + ' account' + name + ' is already linked to this XBuilder Account. No need to link it again.'
      )
    }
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
      spacingTextZh('已绑定' + provider + '账号，取消登录不会解除绑定。'),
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
        spacingTextZh('该' + label(pending.value.provider) + '账号已绑定其他 XBuilder 账号，请换一个。'),
        'This ' +
          label(pending.value.provider) +
          ' account is linked to another XBuilder Account. Try a different account or sign-in method.'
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
    case 'targetChoice':
    case 'create':
      return 'choose'
    case 'verify':
      return state.value.purpose === 'add' ? 'add' : managing.value ? 'manage' : 'choose'
    case 'link':
      return 'verify'
    case 'proof':
    case 'remove':
      return 'verify'
    case 'add':
      return 'manage'
    default:
      return null
  }
})
// Only reversible steps belong to the browser's Back stack. New scenarios and completed
// actions start a fresh trail so going back cannot undo a link, removal or sign-out.
let trail = snapshot?.trail ?? Date.now()
let depth = snapshot?.depth ?? 0
let restoring = false
const screen = computed(() => picking.value || reviewScene.value)
watch(
  [state, i18n.lang, screen],
  ([data, lang, current], [, , previous]) => {
    const url = new URL(location.href)
    if (reviewScene.value === 'login') url.searchParams.delete('scene')
    else url.searchParams.set('scene', reviewScene.value)
    if (lang === 'en' || url.searchParams.has('lang')) url.searchParams.set('lang', lang)
    const changed = previous != null && current !== previous && !restoring
    const push = changed && back.value != null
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
  restoreProfiles(saved.state)
  state.value = saved.state
}
window.addEventListener('popstate', restoreStep)
onBeforeUnmount(() => window.removeEventListener('popstate', restoreStep))

const authenticating = ref<string | null>(null)
const accountEntry = computed(
  () => sceneId.value === 'local' || firstStep(sceneId.value) === 'consent' || sceneId.value === 'H01-16'
)
const appLogin = computed(() => appPages.includes(page.value) && !accountEntry.value && !authenticating.value)
const isLoginHome = computed(() => page.value === 'login' && !authenticating.value && !picking.value)
let previewTimer: number | null = null
function stopPreview() {
  if (previewTimer != null) window.clearTimeout(previewTimer)
  previewTimer = null
  authenticating.value = null
}
onBeforeUnmount(stopPreview)
watch(en, () => {
  stopPreview()
  state.value.pickingProvider = ''
})
function switchReviewApp(name: string | null) {
  if (!name || name === appName) return
  const url = new URL(location.href)
  url.searchParams.set('app', name.toLowerCase())
  url.searchParams.set('lang', i18n.lang.value)
  if (reviewScene.value !== 'login') url.searchParams.set('scene', reviewScene.value)
  else url.searchParams.delete('scene')
  url.searchParams.delete('from')
  location.assign(url.href)
}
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
  s.pickingProvider = ''
  if (s.scene.startsWith('H') || s.scene === 'proofExpired') s.scene = 'login'
  s.retryAfter = null
  s.step = step
  s.issue = null
  if (step === 'login' || step === 'manage' || step === 'current') {
    s.purpose = 'login'
    s.target = -1
  }
  if (step === 'choose' || step === 'targetChoice') s.target = -1
  if (!['consent', 'denied', 'cancelled'].includes(step)) s.notice = null
}

function changeMethod() {
  state.value.verifiedWith = ''
  state.value.candidate = -1
  trail++
  depth = 0
  restoring = true
  useAnother()
}

function goBack() {
  if (authenticating.value) {
    stopPreview()
    return
  }
  if (page.value === 'switch' || page.value === 'choose') return changeMethod()
  if (page.value === 'link' && canReselect.value) {
    state.value.target = -1
    go('verify')
    return
  }
  if (depth > 0) {
    history.back()
    return
  }
  // A direct scene link has no previous entry. Replace it instead of pushing a reverse path.
  restoring = true
  if (picking.value) state.value.pickingProvider = ''
  else if (back.value) go(back.value)
}

function signIn(index: number, provider?: string) {
  const s = state.value
  if (provider || index !== s.active) {
    s.signInMethod =
      provider === 'password' ? provider : previewProviders.find((p) => p.displayName === provider)?.name ?? ''
  }
  s.active = index
  if (s.scene === 'local') {
    s.lastMethod = s.signInMethod
    go('manage')
  } else if (!provider && grantMode.value === 'covered') returnToApp(true)
  else go('consent')
}
function approve() {
  if (grantMode.value !== 'covered') account.value.grant = state.value.scene === 'expanded' ? 'write' : 'read'
  if (state.value.signInMethod) state.value.lastMethod = state.value.signInMethod
  returnToApp(true)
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
  go('login')
}
function chooseIdentity(owner: number, method: AccountMethod) {
  const s = state.value
  if (page.value === 'verify') {
    s.pickingProvider = ''
    if (owner < 0) s.issue = 'verification'
    else verified(owner, method.provider)
    return
  }
  s.pending = method
  if (page.value === 'add') {
    if (owner >= 0) {
      if (owner === s.active) {
        go('manage')
        s.notice = 'already'
      } else {
        go('add')
        s.issue = 'occupied'
      }
      return
    }
    s.target = s.active
    go('verify')
  } else if (owner >= 0) selectAccount(owner, method.provider)
  else go('choose')
}
function linkLabel(provider: string) {
  return account.value.methods.some((m) => m.provider === provider)
    ? t(spacingTextZh('绑定另一个' + provider + '账号'), 'Link another ' + provider + ' account')
    : t(
        spacingTextZh('绑定' + provider + '账号'),
        'Link ' + (provider === 'Apple' || provider === 'X' ? 'an ' : 'a ') + provider + ' account'
      )
}
function chooseProvider(provider: string) {
  if (authenticating.value) return
  state.value.issue = null
  state.value.notice = null
  const hasLinkedAccount = state.value.accounts.some((user) =>
    user.methods.some((method) => method.enabled && method.provider === provider)
  )
  if (
    page.value === 'add' ||
    (page.value === 'verify' && !target.value) ||
    (page.value === 'login' && hasLinkedAccount)
  ) {
    state.value.pickingProvider = provider
    return
  }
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
  } else signIn(owner, provider)
}
function verified(index: number, method: string) {
  state.value.verifiedWith = method
  state.value.target = index
  go(state.value.purpose === 'remove' ? 'remove' : 'link')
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
      id: String(10001 + state.value.accounts.length),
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
const cancelLabel = computed(() =>
  state.value.purpose === 'add'
    ? t('取消绑定', 'Cancel linking')
    : state.value.purpose === 'remove'
      ? t('取消解绑', 'Cancel unlinking')
      : t('取消登录', 'Cancel sign-in')
)
const timedOut = computed(() => ['H02-05', 'H02-06', 'H02-12'].includes(sceneId.value))
const verifyingExisting = computed(() => !managing.value && !!target.value)
const waitProvider = computed(() => {
  if (sceneId.value === 'wait' || sceneId.value === 'H02-02') return t('微信', 'WeChat')
  return verifyingExisting.value ? 'Google' : 'GitHub'
})
const moreOpen = ref(false)
watch(
  [state, sceneId],
  () => {
    moreOpen.value = sceneId.value === 'H02-07' || sceneId.value === 'H02-13'
  },
  { immediate: true }
)
function toggleWaitMenu(open: boolean) {
  moreOpen.value = open
  const s = state.value
  if (s.scene === 'H02-01' || s.scene === 'H02-07') s.scene = open ? 'H02-07' : 'H02-01'
  if (s.scene === 'H02-03' || s.scene === 'H02-13') s.scene = open ? 'H02-13' : 'H02-03'
}
function retryVerification() {
  const s = state.value
  if (s.purpose === 'remove') start('H02-11')
  else if (s.purpose === 'add') start('H02-10')
  else if (verifyingExisting.value) start(s.target === 1 ? 'H02-03' : 'H02-02')
  else start(s.scene === 'wait' ? 'wait' : 'H02-01')
}
function checkResult() {
  switch (sceneId.value) {
    case 'wait':
      return signIn(0, '微信')
    case 'H02-02':
      return verified(0, '微信')
    case 'H02-13':
    case 'H02-03':
      return verified(1, 'Google')
    case 'H02-04':
      return go('choose')
    case 'H02-10':
      return go('verify')
    case 'H02-11':
      return verified(0, 'GitHub')
    case 'H02-08':
      return start('H02-04')
    default:
      return start('H02-08')
  }
}
</script>

<template>
  <AccountLayout
    :step="state.returnedToApp ? 'returned' : picking ? 'providerChoice' : authenticating ? 'redirect' : page"
    :hide-illustration="!appLogin || !!picking || appName !== 'XBuilder' || state.returnedToApp"
    :show-brand="!picking && !state.returnedToApp && !appLogin"
    :app-name="appName"
    :app-logo="appLogo"
    :management="!picking && (page === 'manage' || managing)"
    :back="!isLoginHome && (!!authenticating || back != null)"
    :back-label="
      page === 'switch' || page === 'choose'
        ? t('改用其他登录方式', 'Use another sign-in method')
        : page === 'targetChoice' || page === 'create'
          ? t('返回账号选项', 'Back to account options')
          : page === 'link' && canReselect && !authenticating
            ? t('换一个 XBuilder 账号', 'Choose another XBuilder Account')
            : undefined
    "
    @back="goBack"
  >
    <template v-if="!state.returnedToApp && !picking && !authenticating">
      <AccountAlert v-if="page === 'login' && error" type="error">{{ error }}</AccountAlert>
      <AccountAlert v-else-if="hint && page !== 'verify'" :type="hintType">{{ hint }}</AccountAlert>
    </template>
    <template v-if="state.returnedToApp">
      <img :src="appLogo" alt="" class="size-14 self-center" />
      <h1 class="m-0 text-center text-2xl">{{ appName }}</h1>
      <p role="status" class="text-center">
        {{
          state.active >= 0 ? t('已模拟登录', 'Simulated sign-in') + ' @' + account.username : t('未登录', 'Signed out')
        }}
      </p>
      <AccountButton primary @click="start('login')">{{ t('重新演示', 'Restart demo') }}</AccountButton>
    </template>
    <div v-else-if="authenticating" class="flex flex-col items-center justify-center gap-6" role="status">
      <UILoading />
      <p>
        {{
          t(spacingTextZh('正在跳转至' + label(authenticating) + '…'), 'Redirecting to ' + label(authenticating) + '…')
        }}
      </p>
    </div>
    <template v-else-if="picking">
      <div class="flex flex-col items-center gap-2">
        <img :src="icons[picking]" alt="" class="size-10" />
        <p class="text-sm">{{ t('模拟第三方验证', 'Simulated third-party verification') }}</p>
        <h1 class="m-0 text-center text-2xl">
          {{ t(spacingTextZh('选择' + picking + '账号'), 'Choose your ' + picking + ' account') }}
        </h1>
      </div>
      <div class="flex flex-col gap-3">
        <AccountChoiceButton
          v-for="{ owner, method } in identityChoices"
          :key="method.id"
          @click="chooseIdentity(owner, method)"
        >
          <template #icon><AccountAvatar :src="method.avatar" class="size-10" /></template>
          {{ method.nickname }}
        </AccountChoiceButton>
      </div>
      <AccountButton v-if="page === 'login'" @click="useAnother">{{
        t('使用其他登录方式', 'Use another sign-in method')
      }}</AccountButton>
    </template>
    <AccountButton v-else-if="sceneId === 'H01-05'" @click="go('cancelled')">{{
      t('取消登录', 'Cancel sign-in')
    }}</AccountButton>
    <template v-else-if="page === 'login'">
      <SignInMethods
        :secondary="false"
        expanded
        hide-password
        :neutral="en"
        :icons="icons"
        :last-method="state.lastMethod"
        :providers="homeProviders"
        :domestic="!en && sceneId !== 'H01-04'"
        @provider="(p) => chooseProvider(p.displayName)"
      />
      <AccountNavButton :class="{ '-mt-3': accountEntry || appName === 'XCanvas' }" @click="go('password')">
        {{ t('使用密码登录', 'Other sign-in options') }}
      </AccountNavButton>
      <AccountBack
        v-if="sceneId === 'H01-11'"
        :label="t('返回账号选择', 'Back to account selection')"
        @click="go('current')"
      />
    </template>
    <template v-else-if="page === 'current'">
      <CurrentAccount
        :app-name="appName"
        :user="account"
        :user-id="accountId"
        :switching="false"
        @continue="signIn(state.active)"
        @switch-account="useAnother"
      />
      <AccountBack :label="t('取消登录', 'Cancel sign-in')" class="-mt-3" @click="go('cancelled')" />
    </template>
    <template v-else-if="page === 'password' || page === 'proof'">
      <PasswordForm
        :key="sceneId"
        :is-submitting="false"
        :initial-values="initialValues"
        :retry-after="state.retryAfter"
        :verify="page === 'proof'"
        :target-username="page === 'proof' ? target?.username ?? null : null"
        @submit="submitPassword"
        @edit="state.issue = null"
      >
        <template v-if="page === 'password' && (appLogin || apple)" #header>
          <h1 class="m-0 text-center text-2xl" :class="{ 'text-[24px]/7 font-semibold': appLogin }">
            {{ appLogin ? appName : 'Other sign-in options' }}
          </h1>
          <template v-if="apple">
            <SignInProvider
              :provider="apple"
              :color-icon="icons[apple.displayName]"
              @click="chooseProvider(apple.displayName)"
            />
            <div class="flex items-center gap-3 text-sm text-text">
              <span class="h-px flex-1 bg-grey-400" />or<span class="h-px flex-1 bg-grey-400" />
            </div>
          </template>
        </template>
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
    </template>
    <AccountConsent
      v-else-if="page === 'consent'"
      first-party
      :en="en"
      :app-name="appName"
      :sign-in-title="
        t('使用你的 XBuilder 账号登录 ' + appName, 'Sign in to ' + appName + ' with your XBuilder Account')
      "
      :app-logo="appLogo"
      :user-id="accountId"
      :username="account.username"
      :name="account.displayName"
      :avatar-url="account.avatar"
      :permissions-title="
        profileOnly
          ? t('允许 ' + appName + ' 访问以下信息', 'Allow ' + appName + ' to access the following information')
          : undefined
      "
      :permissions="permissions"
      :notice="consentNotice"
      :mode="grantMode"
      @approve="approve"
      @decline="go(grantMode !== 'expanded' ? 'cancelled' : 'denied')"
    />
    <AccountResult
      v-else-if="result"
      :compact-icon="sceneId === 'H14-08'"
      :page="
        sceneId === 'H14-11'
          ? 'wait'
          : sceneId === 'H14-08'
            ? 'cancelled'
            : sceneId === 'H14-10'
              ? 'created'
              : sceneId === 'H14-13'
                ? 'expired'
                : 'invalid'
      "
      :title="t(...result.title)"
    >
      <p class="text-center" :class="{ 'relative -top-3': sceneId === 'H14-08' }" role="status">
        {{ t(...result.body) }}
      </p>
      <template #actions>
        <AccountButton v-if="result.action === 'app'" primary @click="returnToApp()">{{
          t('返回 ', 'Return to ') + appName
        }}</AccountButton>
        <AccountButton v-else-if="result.action" primary @click="start(result.action)">{{
          t('重新登录', 'Sign in again')
        }}</AccountButton>
      </template>
    </AccountResult>
    <template v-else-if="page === 'wait'">
      <div class="flex items-center justify-between gap-2">
        <AccountBack
          v-if="state.purpose === 'add'"
          class="w-auto!"
          :label="t('重新选择平台', 'Choose another platform')"
          @click="go('add')"
        />
        <AccountBack
          v-else-if="target"
          class="w-auto!"
          :label="t('其他验证方式', 'Other verification methods')"
          @click="go('verify')"
        />
        <AccountBack v-else class="w-auto!" :label="t('其他登录方式', 'Other sign-in methods')" @click="changeMethod" />
        <UIDropdown
          v-if="!timedOut || verifyingExisting"
          trigger="click"
          placement="bottom-end"
          :visible="moreOpen"
          @update:visible="toggleWaitMenu"
        >
          <template #trigger>
            <UIButton
              type="neutral"
              shape="square"
              :aria-expanded="moreOpen"
              :aria-label="t('更多操作', 'More options')"
              ><UIIcon type="more"
            /></UIButton>
          </template>
          <UIMenu>
            <UIMenuItem v-if="!timedOut" @click="retryVerification">{{
              t('重新发起验证', 'Restart verification')
            }}</UIMenuItem>
            <template v-if="verifyingExisting">
              <UIMenuItem @click="go('choose')">{{ t('返回账号选项', 'Back to account options') }}</UIMenuItem>
              <UIMenuItem @click="changeMethod">{{ t('改用其他登录方式', 'Use another sign-in method') }}</UIMenuItem>
            </template>
          </UIMenu>
        </UIDropdown>
      </div>
      <AccountResult
        :page="timedOut ? 'expired' : sceneId === 'H02-04' ? 'created' : 'wait'"
        :title="
          timedOut
            ? t(waitProvider + ' 验证超时', waitProvider + ' verification timed out')
            : sceneId === 'H02-04'
              ? t('已收到 GitHub 验证结果', 'GitHub verification received')
              : title
        "
      >
        <AccountSection
          v-if="target"
          :title="
            state.purpose === 'add'
              ? t('当前账号', 'Current account')
              : t('待验证的 XBuilder 账号', 'XBuilder Account to verify')
          "
        >
          <AccountSummary :name="target.displayName" :username="target.username" :avatar-url="target.avatar" />
        </AccountSection>
        <p v-if="!timedOut && sceneId !== 'H02-04'" class="text-center text-balance">
          {{
            t(spacingTextZh('请在' + waitProvider + '完成验证。'), 'Complete verification with ' + waitProvider + '.')
          }}
        </p>
        <AccountAlert v-if="sceneId === 'H02-08'" type="info">{{
          t('暂未收到验证结果。', 'No verification result yet.')
        }}</AccountAlert>
        <template #actions>
          <AccountButton v-if="timedOut" primary @click="retryVerification">{{
            t('重新发起 ' + waitProvider + ' 验证', 'Restart ' + waitProvider + ' verification')
          }}</AccountButton>
          <AccountButton v-else primary @click="checkResult">{{
            sceneId === 'H02-04' ? t('继续', 'Continue') : t('刷新状态', 'Refresh status')
          }}</AccountButton>
          <AccountButton @click="go(managing ? 'manage' : 'cancelled')">{{ cancelLabel }}</AccountButton>
        </template>
      </AccountResult>
    </template>
    <AccountResult
      v-else-if="['expired', 'offline', 'invalid', 'denied', 'cancelled'].includes(page)"
      :page="createdPaused ? 'created' : page"
      :title="title"
    >
      <template v-if="page === 'expired' || page === 'invalid' || page === 'offline'">
        <p class="text-center text-balance">
          {{
            page === 'offline'
              ? t('请检查网络连接后重试。', 'Check your connection and try again.')
              : t('请返回应用重新登录。', 'Return to the app to sign in again.')
          }}
        </p>
      </template>
      <template v-else>
        <p v-if="createdPaused" class="text-center text-balance">
          {{
            t(
              '这次没有登录 ' + appName + '。' + spacingTextZh('下次可以用' + label(pending.provider) + '登录。'),
              'You haven’t signed in to ' + appName + '. Next time, use ' + label(pending.provider) + '.'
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
      </template>
      <template #actions>
        <AccountButton
          v-if="page === 'expired' || page === 'invalid' || page === 'offline'"
          primary
          @click="page === 'offline' ? go('choose') : returnToApp()"
        >
          {{ page === 'offline' ? t('重试', 'Retry') : t('返回 ', 'Return to ') + appName }}
        </AccountButton>
        <template v-else>
          <AccountButton v-if="createdPaused" primary @click="go('consent')">{{
            t('继续登录', 'Continue sign-in')
          }}</AccountButton>
          <AccountButton v-if="onlinePreview" :primary="!createdPaused" @click="returnToApp()">
            {{ projectPath ? t('返回作品', 'Back to project') : t('返回 ' + appName, 'Return to ' + appName) }}
          </AccountButton>
          <AccountButton v-if="!createdPaused" @click="restartLogin">
            {{ t('重新登录', 'Try signing in again') }}
          </AccountButton>
        </template>
      </template>
    </AccountResult>
    <template v-else>
      <div class="text-center">
        <h1 class="m-0 text-2xl">{{ title }}</h1>
        <p v-if="page === 'create'" class="mt-2">
          {{
            t(
              spacingTextZh('创建后可用' + (pending.nickname ? identityLabel : label(pending.provider)) + '登录。'),
              'You can sign in with ' + (pending.nickname ? identityLabel : label(pending.provider)) + '.'
            )
          }}
        </p>
      </div>
      <AccountSummary
        v-if="page === 'add'"
        :user-id="accountId"
        :name="account.displayName"
        :username="account.username"
        :avatar-url="account.avatar"
      />
      <template v-else-if="page === 'verify' && target">
        <AccountSummary
          :name="target.displayName"
          :username="target.username"
          :avatar-url="target.avatar"
          :user-id="target.id"
        />
        <p class="text-center text-balance">{{ verificationHint }}</p>
      </template>
      <template v-else-if="page === 'verify'">
        <AccountSection :title="t('待绑定的第三方账号', 'Third-party account to link')">
          <AccountMethodIdentity :method="pending" :en="en" pending />
        </AccountSection>
        <p class="text-center text-balance">
          {{
            t(
              '请使用已有的登录方式，验证要绑定的 XBuilder 账号。',
              'Verify with an existing sign-in method for the XBuilder Account you want to link.'
            )
          }}
        </p>
      </template>
      <AccountAlert v-if="notice && page === 'manage' && state.notice !== 'already'" type="success">
        {{ notice }}
      </AccountAlert>
      <AccountAlert v-if="error" :type="state.issue === 'interrupted' ? 'info' : 'error'">{{ error }}</AccountAlert>
      <AccountAlert v-else-if="page === 'verify' && hint" :type="hintType">{{ hint }}</AccountAlert>
      <MethodOptions
        v-if="page === 'add' || (page === 'verify' && sceneId !== 'H07-08')"
        :providers="providers"
        :secondary="false"
        :mode="page"
        :disabled="!!authenticating"
      >
        <template #default="{ provider }">
          <div v-if="page === 'verify' && target" class="flex flex-col gap-3">
            <AccountChoiceButton
              v-for="method in target.methods.filter((m) => m.enabled && m.provider === provider.displayName)"
              :key="method.id"
              @click="chooseProvider(method.provider)"
            >
              <template #icon><AccountAvatar :src="method.avatar" class="size-10" /></template>
              {{ label(method.provider) }}
              <template #detail>{{ method.nickname || method.boundAt }}</template>
            </AccountChoiceButton>
          </div>
          <AccountChoiceButton v-else-if="page === 'verify'" @click="chooseProvider(provider.displayName)">
            <template #icon><img :src="icons[provider.displayName]" class="size-6" alt="" /></template>
            {{ label(provider.displayName) }}
          </AccountChoiceButton>
          <AccountButton v-else @click="chooseProvider(provider.displayName)">
            <img :src="icons[provider.displayName]" class="size-6 shrink-0" alt="" />
            {{ linkLabel(provider.displayName) }}
          </AccountButton>
        </template>
        <template v-if="page === 'verify'" #password>
          <AccountChoiceButton v-if="providers.length" @click="go('proof')">
            <template #icon><img :src="passwordIcon" alt="" class="size-6" /></template>
            {{ passwordLabel }}
          </AccountChoiceButton>
          <AccountButton v-else primary @click="go('proof')">
            <img :src="passwordIcon" alt="" class="size-6 shrink-0 brightness-0 invert" />
            {{ passwordLabel }}
          </AccountButton>
        </template>
      </MethodOptions>
      <AccountButton v-if="page === 'verify'" class="-mt-3" @click="go(managing ? 'manage' : 'cancelled')">{{
        cancelLabel
      }}</AccountButton>
      <AccountChoice
        v-else-if="
          page === 'choose' || page === 'targetChoice' || page === 'create' || page === 'link' || page === 'switch'
        "
        :key="state.scene"
        :page="page"
        :en="en"
        :app-name="appName"
        :signed-in="state.active >= 0"
        :managing="managing"
        :verified-with="managing ? '' : label(state.verifiedWith)"
        :account="account"
        :accounts="state.accounts"
        :candidate="candidate"
        :target="target"
        :pending="pending"
        :provider-icon="icons[switchProvider]"
        :profile-state="state.scene"
        :provider="
          page === 'switch'
            ? switchProvider === 'password'
              ? t('密码', 'Password')
              : label(switchProvider)
            : label(pending.provider)
        "
        @bind-current="bindCurrent"
        @choose-target="go(state.active >= 0 ? 'targetChoice' : 'verify')"
        @verify="go('verify')"
        @register="go('create')"
        @create="create"
        @link="link"
        @skip-link="signIn(state.target, state.verifiedWith)"
        @cancel="go(managing ? 'manage' : 'cancelled')"
        @switch-account="signIn(state.candidate, switchProvider)"
      />
      <AccountMethods
        v-else-if="page === 'manage'"
        :key="sceneId"
        :initial-page="sceneId === 'H09-08' ? 2 : 1"
        :load-failed="sceneId === 'H09-07'"
        :en="en"
        :methods="account.methods"
        :user-id="accountId"
        :username="account.username"
        :name="account.displayName"
        :avatar-url="account.avatar"
        @retry="go('manage')"
        @logout="logout"
        @remove="verifyRemoval"
        @add="add"
      >
        <template #linked-notice>
          <AccountAlert v-if="state.notice === 'already'" type="info">{{ notice }}</AccountAlert>
        </template>
      </AccountMethods>
      <AccountRemove
        v-else-if="page === 'remove'"
        :key="sceneId"
        :en="en"
        :methods="account.methods"
        :selected-id="state.selectedId"
        :expanded="['H11-03', 'H11-05'].includes(sceneId)"
        :expired="sceneId === 'H11-04'"
        @confirm="remove"
      >
        <template #expired
          ><AccountButton primary @click="go('verify')">{{ t('重新验证', 'Verify again') }}</AccountButton></template
        >
      </AccountRemove>
      <AccountButton v-if="page === 'remove'" class="-mt-3" @click="go('manage')">{{ cancelLabel }}</AccountButton>
    </template>

    <details
      v-if="
        !picking &&
        !authenticating &&
        ['H05-14', 'H06-02', 'H07-14', 'H07-21', 'H08-05', 'H08-06', 'H11-06'].includes(sceneId)
      "
      open
      class="text-center text-sm"
    >
      <summary class="cursor-pointer">{{ t('更多操作', 'More options') }}</summary>
      <div class="mt-3 flex flex-col gap-3">
        <AccountButton v-if="page === 'link' || page === 'remove'" @click="go('verify')">{{
          t('重新验证', 'Verify again')
        }}</AccountButton>
        <AccountButton v-if="page === 'proof'" @click="go('choose')">{{
          t('返回账号选项', 'Back to account options')
        }}</AccountButton>
        <AccountButton v-if="!managing" @click="changeMethod">{{
          t('改用其他登录方式', 'Use another sign-in method')
        }}</AccountButton>
      </div>
    </details>
    <template v-if="review" #footer>
      <footer class="flex flex-wrap items-center justify-center gap-3 p-4 text-sm text-grey-900 tablet:py-2">
        <label class="flex items-center gap-2">
          {{ t('设计评审', 'Design review') }}
          <span class="sr-only">{{ t('应用', 'Application') }}</span>
          <UISelect class="w-32" :value="appName" @update:value="switchReviewApp">
            <UISelectOption value="XBuilder">XBuilder</UISelectOption>
            <UISelectOption value="XCanvas">XCanvas</UISelectOption>
          </UISelect>
        </label>
        <template v-if="reviewGroup && !state.returnedToApp">
          <label>
            <span class="sr-only">{{ t('页面类型', 'Page group') }}</span>
            <UISelect :key="String(en)" class="w-48" :value="reviewGroup.code" @update:value="selectGroup">
              <UISelectOption v-for="group in reviewGroups" :key="group.code" :value="group.code">
                {{ group.code }} · {{ t(group.zh, group.en) }}
              </UISelectOption>
            </UISelect>
          </label>
          <label>
            <span class="sr-only">{{ t('页面状态', 'Page state') }}</span>
            <UISelect
              :key="reviewGroup.code + en"
              class="w-64 max-w-full"
              :value="reviewScene"
              @update:value="(value) => value && start(value as Scene)"
            >
              <UISelectOption v-for="item in reviewGroup.states" :key="item.scene" :value="item.scene">
                {{ item.code }} · {{ t(item.zh, item.en).replace('{app}', appName) }}
              </UISelectOption>
            </UISelect>
          </label>
        </template>
        <button
          type="button"
          class="link-boring min-h-8 cursor-pointer border-none bg-transparent p-0 text-base not-hover:not-active:text-text"
          @click="start('login')"
        >
          {{ t('重置', 'Reset') }}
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
