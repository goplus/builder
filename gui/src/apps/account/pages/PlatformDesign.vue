<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'

import AccountButton from '@/components/account/AccountButton.vue'
import type { PasswordSignInPayload } from '@/apis/account'
import AccountConsent from '@/components/account/AccountConsent.vue'
import AccountLayout from '@/components/account/sign-in/AccountLayout.vue'
import MethodOptions from '@/components/account/sign-in/MethodOptions.vue'
import SignInMethods from '@/components/account/sign-in/SignInMethods.vue'
import PasswordForm from '@/components/account/sign-in/password-section/PasswordForm.vue'
import { providerIcons, signInProviders } from '@/components/account/sign-in/provider-button/provider'
import { UIButton, UIIcon, UILoading, UISelect, UISelectOption } from '@/components/ui'
import { useI18n } from '@/utils/i18n'
import { spacingTextZh } from '@/utils/utils'

import { exampleAccounts, identity, previewProviders } from './account-fixtures'
import AccountChoice from './AccountChoice.vue'
import AccountAssist from './AccountAssist.vue'

const params = new URLSearchParams(location.search)
const scenes = {
  platforms: ['跨平台登录', 'Cross-platform sign-in'],
  wechat: ['微信小程序登录', 'WeChat mini program sign-in'],
  ios: ['iOS 应用登录', 'iOS app sign-in'],
  android: ['Android 应用登录', 'Android app sign-in'],
  assist: ['小程序协助验证', 'Cross-device verification'],
  login: ['登录 XBuilder', 'Sign in to XBuilder'],
  password: ['使用密码登录', 'Sign in with a password'],
  switch: ['选择 XBuilder 账号', 'Choose an XBuilder account'],
  choose: ['以前在这里做过作品吗？', 'Have you made projects here before?'],
  create: ['创建 XBuilder 账号', 'Create an XBuilder account'],
  verify: ['找到你原来的账号', 'Find your existing account'],
  proof: ['使用密码验证', 'Verify with a password'],
  link: ['确认绑定登录方式', 'Link this sign-in method?'],
  consent: ['确认授权', 'Review permissions'],
  done: ['登录成功', 'Signed in'],
  denied: ['已拒绝访问', 'Access declined'],
  cancelled: ['已取消登录', 'Sign-in canceled']
}
const sceneKeys = ['platforms', 'wechat', 'ios', 'android', 'assist'] as const
type Scene = (typeof sceneKeys)[number]
type Step = keyof typeof scenes

function initialState(scene: Scene) {
  const { wechat, qq, github, main, alex } = exampleAccounts()
  const mini = scene === 'wechat' || scene === 'assist'
  if (mini) main.methods = [{ ...github, nickname: 'jia-dev' }, qq]
  return {
    scene,
    step: scene as Step,
    route: null as 'system' | 'app' | null,
    handoff: 'active' as 'active' | 'paused' | 'expired' | 'returned',
    assistStage: 'start' as 'start' | 'browser' | 'verified' | 'review',
    assistCode: 'VFKQ WXRP',
    accounts: [main, alex],
    active: -1,
    target: -1,
    candidate: 1,
    pending: mini ? wechat : github,
    notice: null as 'linked' | 'created' | null,
    issue: null as 'password' | 'verification' | null,
    more: false,
    otherMethods: false
  }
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
const snapshot = navigation?.type === 'navigate' ? null : history.state?.platformPreview
const state = ref<ReturnType<typeof initialState>>(
  snapshot?.state ?? initialState(sceneKeys.includes(initial) ? initial : 'platforms')
)
i18n.setLang(snapshot?.lang ?? (params.get('lang') === 'en' ? 'en' : 'zh'))
const page = computed(() => state.value.step)
const otherLogin = computed(() => page.value === 'login' && state.value.more)
const otherMethods = computed(() => page.value === 'verify' && state.value.otherMethods)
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
watch(
  [state, i18n.lang],
  ([data, lang]) => {
    const url = new URL(location.href)
    url.searchParams.set('scene', data.scene)
    if (lang === 'en' || url.searchParams.has('lang')) url.searchParams.set('lang', lang)
    history.replaceState(
      { ...history.state, platformPreview: { state: JSON.parse(JSON.stringify(data)), lang } },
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
const canReselect = computed(() => !mini.value)
const verificationHint = computed(() =>
  target.value
    ? t(
        '请先验证 @' + target.value.username + '，再添加「' + identityLabel.value + '」。',
        'Verify @' + target.value.username + ' before linking ' + identityLabel.value + '.'
      )
    : t('选择上次登录的方式，找到以前的作品。', 'Choose how you signed in last time to find your projects.')
)
const providers = computed(() => {
  const choices = signInProviders(previewProviders, domestic).filter((p) => {
    if (!['verify', 'proof'].includes(page.value)) return true
    if (mini.value) return p.name === 'github'
    if (!target.value) return p.displayName !== pending.value.provider
    return target.value.methods.some((m) => m.enabled && m.provider === p.displayName)
  })
  return choices
})
const title = computed(() => {
  if (otherMethods.value) return t('其他验证方式', 'Other ways to verify')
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
      return null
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
      return 'choose'
    case 'proof':
    case 'link':
      return 'verify'
    default:
      return null
  }
})
const cancelLabel = computed(() => {
  if (inCaller.value) return state.value.handoff === 'paused' && !result.value ? t('取消登录', 'Cancel sign-in') : null
  if (!result.value && (state.value.route || (mini.value && page.value !== 'wechat')))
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
  if (step === 'login') s.target = -1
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
  go('cancelled')
}

function signIn(index: number) {
  state.value.active = index
  go('consent')
}
function bindCurrent() {
  state.value.target = state.value.active
  go('verify')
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
  go('link')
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
function link() {
  if (page.value !== 'link' || !target.value) return
  target.value.methods.push(pending.value)
  signIn(state.value.target)
  state.value.notice = 'linked'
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
      :providers="providers"
      :domestic="domestic"
      @more="state.more = true"
      @back="goBack"
      @provider="(p) => chooseProvider(p.displayName)"
      @password="go('password')"
    />
    <template v-else-if="page === 'password' || page === 'proof'">
      <PasswordForm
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
      :en="en"
      app-name="XAtom"
      :app-logo="null"
      :username="account.username"
      :name="account.displayName"
      :avatar-url="account.avatar"
      :permissions="[
        { label: t('查看你的昵称、头像等账号资料', 'View your profile, including your name and picture') }
      ]"
      :notice="consentNotice"
      mode="first"
      :allow-switch="!mini"
      @approve="go('done')"
      @decline="go('denied')"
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
      </div>
      <p v-if="error" role="alert" class="text-center text-balance text-danger-600">{{ error }}</p>
      <MethodOptions
        v-if="page === 'verify'"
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
      <AccountChoice
        v-else-if="page === 'choose' || page === 'create' || page === 'link' || page === 'switch'"
        :page="page"
        :en="en"
        :signed-in="state.active >= 0"
        :account="account"
        :accounts="state.accounts"
        :candidate="candidate"
        :target="target"
        :pending="pending"
        :provider="label(pending.provider)"
        :icon="icons[pending.provider]"
        @bind-current="bindCurrent"
        @verify="go('verify')"
        @register="go('create')"
        @create="create"
        @link="link"
        @keep="signIn(state.active)"
        @switch-account="signIn(state.candidate)"
      />
    </template>

    <template #footer>
      <footer class="flex flex-wrap items-center justify-center gap-3 p-4 text-sm text-grey-900 tablet:py-2">
        <label class="flex items-center gap-2"
          >{{ t('设计评审', 'Design review') }}
          <UISelect
            :key="String(en)"
            class="w-52"
            :value="state.scene"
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
          @click="start('platforms')"
        >
          {{ t('重置', 'Reset') }}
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
