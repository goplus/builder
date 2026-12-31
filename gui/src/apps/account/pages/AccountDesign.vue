<script setup lang="ts">
import AccountMoreActions from '@/components/account/AccountMoreActions.vue'
import AccountButtonGroup from '@/components/account/AccountButtonGroup.vue'
import { computed, onBeforeUnmount, ref, watch } from 'vue'

import AccountButton from '@/components/account/AccountButton.vue'
import type { IdentityProvider, PasswordSignInPayload } from '@/apis/account'
import { canRemove, type AccountMethod } from '@/components/account/account-method'
import AccountConsent from '@/components/account/AccountConsent.vue'
import AccountMethods from '@/components/account/AccountMethods.vue'
import AccountRemove from '@/components/account/AccountRemove.vue'
import AccountSection from '@/components/account/AccountSection.vue'
import AccountVerificationAccounts from './AccountVerificationAccounts.vue'
import AccountSummary from '@/components/account/AccountSummary.vue'
import AccountProviderLabel from '@/components/account/AccountProviderLabel.vue'
import AccountName from '@/components/account/AccountName.vue'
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
import { UIMenuItem, UILoading, UISelect, UISelectOption } from '@/components/ui'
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
import AccountCardHeading from './AccountCardHeading.vue'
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
    state.value.appSignedIn = signedIn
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
  if (page.value === 'switch') {
    if (state.value.active < 0) return 'H03-03'
    if (state.value.active === state.value.candidate) return 'H03-04'
  }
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
const candidate = computed(() => state.value.accounts[state.value.candidate])
const pending = computed(() => state.value.pending)
const switchProvider = computed(() => state.value.verifiedWith || (en.value ? 'Google' : '微信'))
const identityLabel = computed(() => {
  const { provider, nickname, boundAt } = pending.value
  return [label(provider), nickname || boundAt].filter(Boolean).join(' · ')
})
const canReselect = computed(() => state.value.purpose === 'login')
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
  const list = [{ label: t('查看你的账号资料', 'View your account profile'), added: false }]
  if (!profileOnly.value)
    list.push({ label: t('修改你的账号资料', 'Edit your account profile'), added: grantMode.value === 'expanded' })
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
const cardDescription = computed(() => {
  const provider = label(pending.value.provider)
  if (page.value === 'create') {
    const identity = pending.value.nickname ? identityLabel.value : provider
    return t(spacingTextZh('创建后可用' + identity + '登录。'), 'You can sign in with ' + identity + '.')
  }
  if (page.value === 'targetChoice')
    return t(
      spacingTextZh('绑定后，你可以使用这个' + provider + '账号登录 ' + appName + '。'),
      'Once linked, you can sign in to ' + appName + ' with this ' + provider + ' account.'
    )
  if (page.value === 'link' && target.value)
    return t(
      spacingTextZh('绑定后，用' + provider + '也能打开') + ' ' + target.value.displayName + ' 的作品。',
      'After linking, you can also use ' + provider + ' to open ' + target.value.displayName + '’s projects.'
    )
  if (page.value === 'remove' && account.value.methods.some((method) => method.id === state.value.selectedId))
    return t('解绑后不能再用它登录，作品会保留。', 'You won’t be able to sign in this way. Your projects will stay.')
  return ''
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
const error = computed(() => {
  switch (state.value.issue) {
    case 'unlinkedIdentity': {
      const provider = label(pending.value.provider)
      return t(
        spacingTextZh('这个' + provider + '账号还没有绑定 XBuilder 账号。请用你以前的登录方式试试。'),
        'This ' + provider + ' account isn’t linked to an XBuilder Account yet. Try the way you signed in before.'
      )
    }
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
const accountEntry = computed(() => firstStep(sceneId.value) === 'consent')
const confirmAccount = computed(() => page.value === 'consent' && grantMode.value === 'covered')
const appLogin = computed(
  () => (confirmAccount.value || (appPages.includes(page.value) && !accountEntry.value)) && !authenticating.value
)
const showStepActions = computed(
  () =>
    !picking.value &&
    !authenticating.value &&
    !state.value.returnedToApp &&
    (page.value === 'verify' ||
      page.value === 'proof' ||
      page.value === 'link' ||
      (!managing.value && ['create', 'targetChoice'].includes(page.value)))
)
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
  if (step === 'verify') s.recheckingRemoval = s.step === 'remove'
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
  if (s.signInMethod) s.lastMethod = s.signInMethod
  if (s.scene === 'local') {
    go('manage')
  } else if (grantMode.value === 'covered' && (!provider || provider === 'password' || s.step === 'switch'))
    returnToApp(true)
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
  go(state.value.active >= 0 ? 'current' : 'login')
}
function useAnother() {
  go('login')
}
function chooseIdentity(owner: number, method: AccountMethod) {
  const s = state.value
  if (page.value === 'verify') {
    s.pickingProvider = ''
    if (owner < 0)
      s.issue =
        method.id === s.pending.id && method.provider === s.pending.provider ? 'unlinkedIdentity' : 'verification'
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
  s.candidate = owner
  go('switch')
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
  else signIn(index, 'password')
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
const resultReceived = computed(() => sceneId.value === 'H02-04')
const timedOut = computed(() => ['H02-05', 'H02-06', 'H02-12'].includes(sceneId.value))
const choosingLoginMethod = computed(() => state.value.purpose !== 'add' && !target.value)
const verifyingExisting = computed(() => !managing.value && !!target.value)
const waitProvider = computed(() => {
  if (sceneId.value === 'wait' || sceneId.value === 'H02-02') return t('微信', 'WeChat')
  return verifyingExisting.value ? 'Google' : 'GitHub'
})
const menuScenes: [Scene, Scene][] = [
  ['H02-01', 'H02-07'],
  ['H02-03', 'H02-13'],
  ['create', 'H05-14'],
  ['targetChoice', 'H06-02'],
  ['verify', 'H07-14'],
  ['proof', 'H07-21'],
  ['link', 'H08-05'],
  ['linkCurrent', 'H08-06'],
  ['remove', 'H11-06']
]
const menuPair = computed(() => menuScenes.find((pair) => pair.includes(reviewScene.value)))
const formKey = computed(() => menuPair.value?.[0] ?? sceneId.value)
const moreOpen = ref(false)
watch(
  [state, screen, authenticating],
  () => {
    moreOpen.value = menuPair.value?.[1] === screen.value
  },
  { immediate: true }
)
function toggleMenu(open: boolean) {
  moreOpen.value = open
  const pair = menuPair.value
  if (pair) state.value.scene = open ? pair[1] : pair[0]
}
const canReverify = computed(
  () =>
    (page.value === 'link' || page.value === 'remove') && !['proofExpired', 'H08-08', 'H11-04'].includes(sceneId.value)
)
const canChangeMethod = computed(
  () => !managing.value && ['create', 'targetChoice', 'verify', 'proof', 'link'].includes(page.value)
)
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
      return selectAccount(0, '微信')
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
    :step="
      state.returnedToApp
        ? 'returned'
        : picking
          ? 'providerChoice'
          : authenticating
            ? 'redirect'
            : confirmAccount
              ? 'current'
              : page
    "
    :hide-illustration="!appLogin || !!picking || state.returnedToApp"
    :show-brand="!picking && !state.returnedToApp"
    :app-name="appName"
    :app-logo="appLogo"
    :management="!state.returnedToApp && (picking ? page === 'add' : page === 'manage' || managing)"
    :back="
      !showStepActions && !isLoginHome && (!!authenticating || (back != null && page !== 'switch' && page !== 'choose'))
    "
    @back="goBack"
  >
    <template v-if="!state.returnedToApp && !picking && !authenticating">
      <AccountCardHeading
        v-if="canReverify || canChangeMethod"
        :title="page === 'proof' ? t('使用密码验证', 'Verify with a password') : title"
        :description="cardDescription"
      >
        <AccountMoreActions :visible="moreOpen" @update:visible="toggleMenu">
          <UIMenuItem v-if="canReverify" @click="go('verify')">{{ t('重新验证', 'Verify again') }}</UIMenuItem>
          <UIMenuItem v-if="page === 'proof'" @click="go('choose')">{{
            t('返回账号选项', 'Back to account options')
          }}</UIMenuItem>
          <UIMenuItem v-if="canChangeMethod" @click="changeMethod">{{
            t('改用其他登录方式', 'Use another sign-in method')
          }}</UIMenuItem>
        </AccountMoreActions>
      </AccountCardHeading>
      <AccountAlert v-if="confirmAccount && hint" type="info">{{ hint }}</AccountAlert>
      <AccountAlert v-else-if="page === 'login' && error" type="error">{{ error }}</AccountAlert>
      <AccountAlert v-else-if="hint && ['login', 'current'].includes(page)" :type="hintType">{{ hint }}</AccountAlert>
    </template>
    <template v-if="state.returnedToApp">
      <div class="flex flex-col items-center gap-3">
        <img :src="appLogo" alt="" class="size-14 self-center" />
        <h1 class="m-0 text-center text-2xl">{{ appName }}</h1>
        <p role="status" class="text-center">
          {{
            state.appSignedIn
              ? t('已模拟登录', 'Simulated sign-in') + ' @' + account.username
              : t('未登录', 'Signed out')
          }}
        </p>
      </div>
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
      <AccountButtonGroup>
        <AccountChoiceButton
          v-for="{ owner, method } in identityChoices"
          :key="method.id"
          @click="chooseIdentity(owner, method)"
        >
          <template #icon><AccountAvatar :src="method.avatar" class="size-10" /></template>
          {{ method.nickname }}
        </AccountChoiceButton>
        <AccountButton v-if="page === 'login'" @click="useAnother">{{
          t('使用其他登录方式', 'Use another sign-in method')
        }}</AccountButton>
      </AccountButtonGroup>
    </template>
    <AccountNavButton v-else-if="sceneId === 'H01-05'" hide-arrow @click="go('cancelled')">{{
      t('取消登录', 'Cancel sign-in')
    }}</AccountNavButton>
    <AccountButtonGroup v-else-if="page === 'login'">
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
      <AccountNavButton @click="go('password')">
        {{ t('使用密码登录', 'Other sign-in options') }}
      </AccountNavButton>
      <AccountBack v-if="sceneId === 'H01-11'" @click="go('current')" />
    </AccountButtonGroup>
    <template v-else-if="page === 'current'">
      <CurrentAccount
        :compact="!accountEntry"
        :app-name="appName"
        :user="account"
        :switching="false"
        @continue="signIn(state.active)"
        @switch-account="useAnother"
      >
        <template #cancel>
          <AccountNavButton hide-arrow @click="go('cancelled')">{{ cancelLabel }}</AccountNavButton>
        </template>
      </CurrentAccount>
    </template>
    <template v-else-if="page === 'password' || page === 'proof'">
      <PasswordForm
        :key="formKey"
        :is-submitting="false"
        :initial-values="initialValues"
        :retry-after="state.retryAfter"
        :verify="page === 'proof'"
        :target-username="page === 'proof' ? target?.username ?? null : null"
        @submit="submitPassword"
        @edit="state.issue = null"
      >
        <template v-if="page === 'proof'" #header>
          <AccountCardHeading v-if="!canChangeMethod" :title="t('使用密码验证', 'Verify with a password')" />
          <AccountVerificationAccounts
            :target="target"
            :current="state.active >= 0 && state.active === state.target"
            :pending="pending"
            :removing="state.purpose === 'remove'"
            :en="en"
          />
        </template>
        <template v-else-if="appLogin || apple" #header>
          <h1 class="m-0 text-center text-2xl" :class="{ 'account-product-title': appLogin }">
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
          <AccountAlert v-if="error" type="error">{{ error }}</AccountAlert>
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
      :embedded="confirmAccount"
      :en="en"
      :app-name="appName"
      :app-logo="appLogo"
      :username="account.username"
      :name="account.displayName"
      :avatar-url="account.avatar"
      :permissions="permissions"
      :notice="confirmAccount ? null : hint ?? null"
      :mode="grantMode"
      @approve="approve"
      @decline="go(grantMode === 'covered' ? 'cancelled' : 'denied')"
    />
    <AccountResult
      v-else-if="result"
      :page="
        sceneId === 'H14-11'
          ? 'resuming'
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
      <p class="text-center" role="status">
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
      <AccountResult
        :page="timedOut ? 'expired' : resultReceived ? 'created' : 'wait'"
        :title="
          timedOut
            ? t(waitProvider + ' 验证超时', waitProvider + ' verification timed out')
            : resultReceived
              ? t('已收到 GitHub 验证结果', 'GitHub verification received')
              : title
        "
      >
        <template #menu>
          <AccountMoreActions
            v-if="!resultReceived && (!timedOut || verifyingExisting)"
            :visible="moreOpen"
            @update:visible="toggleMenu"
          >
            <UIMenuItem v-if="!timedOut" @click="retryVerification">{{
              t('重新发起验证', 'Restart verification')
            }}</UIMenuItem>
            <template v-if="verifyingExisting">
              <UIMenuItem @click="go('choose')">{{ t('返回账号选项', 'Back to account options') }}</UIMenuItem>
              <UIMenuItem @click="changeMethod">{{ t('改用其他登录方式', 'Use another sign-in method') }}</UIMenuItem>
            </template>
          </AccountMoreActions>
        </template>
        <div v-if="!resultReceived" class="flex max-w-full items-center gap-3 self-center">
          <AccountAvatar v-if="target" :src="target.avatar" class="size-10" />
          <div class="min-w-0" :class="target ? 'text-left' : 'text-center'">
            <AccountName v-if="target" class="text-xl text-title" :text="target.displayName" />
            <p v-if="timedOut" class="text-balance">
              {{
                choosingLoginMethod
                  ? t('请重新验证，或改用其他登录方式', 'Try again or use another sign-in method')
                  : t('请重新验证，或选择其他验证方式', 'Try again or choose another verification method')
              }}
            </p>
            <p v-else class="text-balance">
              {{ t(spacingTextZh('请在' + waitProvider + '完成验证'), 'Complete verification with ' + waitProvider) }}
            </p>
          </div>
        </div>
        <AccountAlert v-if="sceneId === 'H02-08'" class="w-full" type="info">{{
          t('暂未收到验证结果', 'No verification result yet')
        }}</AccountAlert>
        <template #actions>
          <AccountButton v-if="timedOut" primary @click="retryVerification">{{
            t('重新发起 ' + waitProvider + ' 验证', 'Restart ' + waitProvider + ' verification')
          }}</AccountButton>
          <AccountButton v-else primary @click="checkResult">{{
            resultReceived ? t('继续', 'Continue') : t('刷新状态', 'Refresh status')
          }}</AccountButton>
          <AccountButton v-if="choosingLoginMethod" @click="changeMethod">{{
            t('改用其他登录方式', 'Use another sign-in method')
          }}</AccountButton>
          <AccountButton v-else-if="state.purpose === 'add'" @click="go('add')">{{
            t('重新选择平台', 'Choose another platform')
          }}</AccountButton>
          <AccountButton v-else @click="go('verify')">{{
            t('其他验证方式', 'Other verification methods')
          }}</AccountButton>
          <AccountNavButton hide-arrow @click="go(managing ? 'manage' : 'cancelled')">{{
            cancelLabel
          }}</AccountNavButton>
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
        <p v-if="page === 'denied'" class="text-center text-balance">
          {{
            t(
              '你的 XBuilder 账号 @' + account.username + ' 仍处于登录状态。',
              'You’re still signed in to your XBuilder Account as @' + account.username + '.'
            )
          }}
          {{ grantMode === 'expanded' ? t('已授权的权限仍然有效。', 'Existing permissions are unchanged.') : '' }}
        </p>
        <p v-else-if="createdPaused" class="text-center text-balance">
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
        <AccountAlert v-if="notice && !createdPaused && state.notice === 'linked'" type="info">
          {{ notice }}
        </AccountAlert>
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
            {{
              state.active >= 0 ? t('返回当前账号', 'Back to current account') : t('重新登录', 'Try signing in again')
            }}
          </AccountButton>
        </template>
      </template>
    </AccountResult>
    <template v-else>
      <AccountCardHeading v-if="!canReverify && !canChangeMethod" :title="title" :description="cardDescription" />
      <AccountAlert
        v-if="hint && (['create', 'link', 'remove'].includes(page) || (page === 'manage' && sceneId === 'H09-09'))"
        :type="hintType"
        >{{ hint }}</AccountAlert
      >
      <AccountSection v-if="page === 'add' || page === 'remove'" compact :title="t('当前账号', 'Current account')">
        <AccountSummary :name="account.displayName" :username="account.username" :avatar-url="account.avatar" />
      </AccountSection>
      <AccountVerificationAccounts
        v-else-if="page === 'verify'"
        :target="target"
        :current="state.active >= 0 && state.active === state.target"
        :pending="pending"
        :removing="state.purpose === 'remove'"
        :en="en"
      />
      <AccountSection
        v-if="page === 'add' || (page === 'verify' && sceneId !== 'H07-08')"
        :title="
          page === 'add'
            ? t('选择要绑定的平台', 'Choose a platform to link')
            : target
              ? t('选择验证方式', 'Choose a verification method')
              : t('选择你以前用过的登录方式', 'Choose a sign-in method you’ve used before')
        "
      >
        <AccountAlert v-if="error" :type="state.issue === 'interrupted' ? 'info' : 'error'">{{ error }}</AccountAlert>
        <AccountAlert v-else-if="page === 'verify' && hint" :type="hintType">{{ hint }}</AccountAlert>
        <MethodOptions :providers="providers" :secondary="false" :mode="page" :disabled="!!authenticating">
          <template #default="{ provider }">
            <template v-if="page === 'verify' && target">
              <AccountChoiceButton
                v-for="method in target.methods.filter((m) => m.enabled && m.provider === provider.displayName)"
                :key="method.id"
                grouped
                @click="chooseProvider(method.provider)"
              >
                <template #icon><AccountAvatar :src="method.avatar" class="size-8" /></template>
                <span v-if="method.nickname">{{ method.nickname }}</span>
                <AccountProviderLabel v-else :name="label(method.provider)" />
                <template #detail>
                  <AccountProviderLabel v-if="method.nickname" :name="label(method.provider)" />
                  <template v-else>{{ method.boundAt }}</template>
                </template>
              </AccountChoiceButton>
            </template>
            <AccountChoiceButton v-else grouped @click="chooseProvider(provider.displayName)">
              <template #icon><img :src="icons[provider.displayName]" class="size-6" alt="" /></template>
              {{ page === 'add' ? linkLabel(provider.displayName) : label(provider.displayName) }}
            </AccountChoiceButton>
          </template>
          <template v-if="page === 'verify'" #password>
            <AccountChoiceButton v-if="providers.length" grouped @click="go('proof')">
              <template #icon
                ><span
                  aria-hidden="true"
                  class="size-6 text-text bg-current mask-contain mask-center mask-no-repeat"
                  :style="{ maskImage: `url(&quot;${passwordIcon}&quot;)` }"
              /></template>
              {{ passwordLabel }}
            </AccountChoiceButton>
            <AccountButton v-else primary @click="go('proof')">
              <span
                aria-hidden="true"
                class="size-6 shrink-0 text-grey-100 bg-current mask-contain mask-center mask-no-repeat"
                :style="{ maskImage: `url(&quot;${passwordIcon}&quot;)` }"
              />
              {{ passwordLabel }}
            </AccountButton>
          </template>
        </MethodOptions>
      </AccountSection>
      <AccountAlert v-else-if="error" :type="state.issue === 'interrupted' ? 'info' : 'error'">{{
        error
      }}</AccountAlert>
      <AccountAlert v-else-if="page === 'verify' && hint" :type="hintType">{{ hint }}</AccountAlert>
      <AccountChoice
        v-if="page === 'choose' || page === 'targetChoice' || page === 'create' || page === 'link' || page === 'switch'"
        :key="formKey"
        :page="page"
        :en="en"
        :signed-in="state.active >= 0"
        :managing="managing"
        :verified-with="managing ? '' : label(state.verifiedWith)"
        :account="account"
        :accounts="state.accounts"
        :candidate="candidate"
        :target="target"
        :pending="pending"
        :profile-state="state.scene"
        :provider="label(pending.provider)"
        @change-method="changeMethod"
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
        :username="account.username"
        :name="account.displayName"
        :avatar-url="account.avatar"
        @retry="go('manage')"
        @logout="logout"
        @remove="verifyRemoval"
        @add="add"
      >
        <template #linked-notice>
          <AccountAlert v-if="hint && sceneId !== 'H09-09'" :type="hintType">{{ hint }}</AccountAlert>
          <AccountAlert v-else-if="notice" :type="state.notice === 'already' ? 'info' : 'success'">{{
            notice
          }}</AccountAlert>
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
        <template #cancel>
          <AccountButton @click="go('manage')">{{ cancelLabel }}</AccountButton>
        </template>
      </AccountRemove>
    </template>

    <AccountButtonGroup v-if="showStepActions" class="step-actions">
      <AccountButton @click="goBack">{{
        page === 'link' && canReselect
          ? t('换一个 XBuilder 账号', 'Choose another XBuilder Account')
          : t('返回', 'Back')
      }}</AccountButton>
      <AccountNavButton
        v-if="
          page !== 'proof' &&
          !(page === 'link' && state.scene === 'resume') &&
          (state.purpose !== 'remove' || state.recheckingRemoval)
        "
        hide-arrow
        @click="go(managing ? 'manage' : 'cancelled')"
        >{{ cancelLabel }}</AccountNavButton
      >
    </AccountButtonGroup>

    <template v-if="review" #footer>
      <footer class="flex flex-wrap items-center justify-center gap-3 p-4 text-sm text-text tablet:py-2">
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
