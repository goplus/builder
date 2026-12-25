<script setup lang="ts">
import { computed, ref } from 'vue'

import { useI18n } from '@/utils/i18n'
import type { PasswordSignInPayload } from '@/apis/account'
import {
  UIButton,
  UIButtonGroup,
  UIButtonGroupItem,
  UIDropdown,
  UIForm,
  UIFormItem,
  UIFullWidthButton,
  UIIcon,
  UIRadio,
  UIRadioGroup,
  UISelect,
  UISelectOption,
  UITextInput,
  useForm
} from '@/components/ui'
import PasswordSection from '@/components/account/sign-in/password-section/PasswordSection.vue'
import logoUrl from '@/components/account/sign-in/logo.svg'
import pcBackgroundUrl from '@/components/account/sign-in/bg.svg'
import pcIllustrationUrl from '@/components/account/sign-in/illustration.svg'

import PrototypeMethods, { type ProviderName } from './prototype/PrototypeMethods.vue'
import PrototypeIdentity from './prototype/PrototypeIdentity.vue'
import PrototypePermissions from './prototype/PrototypePermissions.vue'
import PrototypeDestination from './prototype/PrototypeDestination.vue'
import PrototypeProviderModal from './prototype/PrototypeProviderModal.vue'
import PrototypeAccountMethods, { type AccountMethodsMode } from './prototype/PrototypeAccountMethods.vue'

useI18n().setLang('zh')

type Screen =
  | 'login'
  | 'moreMethods'
  | 'waiting'
  | 'choose'
  | 'profile'
  | 'verify'
  | 'link'
  | 'consent'
  | 'methods'
  | 'addMethod'
  | 'removeMethod'
type Account = 'jia' | 'rowan'
type AuthenticationResult = 'bound' | 'unbound'

const screens: { value: Screen; label: string }[] = [
  { value: 'login', label: 'H01 登录' },
  { value: 'moreMethods', label: 'H01 更多登录方式' },
  { value: 'waiting', label: 'H02 等待验证' },
  { value: 'choose', label: 'H04 创建或绑定账号' },
  { value: 'profile', label: 'H05 自定义新账号信息' },
  { value: 'verify', label: 'H07 验证账号' },
  { value: 'link', label: 'H08 确认绑定' },
  { value: 'methods', label: 'H09 已绑定的账号' },
  { value: 'addMethod', label: 'H10 绑定第三方账号' },
  { value: 'removeMethod', label: 'H11 确认解绑' },
  { value: 'consent', label: 'H13 确认授权' }
]
const providerNames: Record<ProviderName, string> = {
  wechat: '微信',
  qq: 'QQ',
  github: 'GitHub',
  google: 'Google',
  apple: 'Apple',
  x: 'X'
}
const providerAvatarClasses: Record<ProviderName, string> = {
  wechat: 'bg-yellow-100 text-yellow-700',
  qq: 'bg-green-100 text-green-700',
  github: 'bg-blue-100 text-blue-700',
  google: 'bg-red-100 text-red-600',
  apple: 'bg-grey-300 text-grey-800',
  x: 'bg-grey-300 text-grey-800'
}
const screen = ref<Screen>('login')
const currentAccount = ref<Account | null>(null)
const authenticationResult = ref<AuthenticationResult>('bound')
const pendingProvider = ref<ProviderName>('github')
const passwordMode = ref(false)
const settingsVisible = ref(false)
const avatarChoice = ref<string | null>('provider')
const returnOutcome = ref<'allowed' | 'denied' | null>(null)
const returnFromPassword = ref(false)
const providerDialogVisible = ref(false)
const providerDialogProvider = ref<ProviderName>('wechat')
const removalProvider = ref<ProviderName>('github')
const removedProviders = ref<ProviderName[]>([])
const simulatedAccountUsername = 'qq-04a48db3648af7a1'
const permissions = ['查看你的账号资料', '修改你的账号资料'] as const
type NavigationEntry = { screen: Screen; passwordMode: boolean }
const navigationHistory = ref<NavigationEntry[]>([])
const previousNavigation = computed<NavigationEntry>(
  () => navigationHistory.value[navigationHistory.value.length - 1] ?? { screen: 'login', passwordMode: false }
)
const verificationOrigin = computed(() => previousNavigation.value.screen)
const backDestinations: Record<Screen, string> = {
  login: '登录首页',
  moreMethods: '其他登录方式',
  waiting: '等待验证',
  choose: '创建或绑定账号',
  profile: '自定义新账号信息',
  verify: '验证已有账号',
  link: '确认绑定',
  consent: '确认授权',
  methods: '已有登录方式',
  addMethod: '添加登录方式',
  removeMethod: '移除确认'
}
const backText = computed(() => {
  const previous = previousNavigation.value
  if (previous.passwordMode) return previous.screen === 'verify' ? '返回密码验证' : '返回密码登录'
  if (
    previous.screen === 'moreMethods' &&
    navigationHistory.value[navigationHistory.value.length - 2]?.screen === 'verify'
  )
    return '返回其他验证方式'
  return `返回${backDestinations[previous.screen]}`
})
const creationForm = useForm({
  username: ['rowan', (value) => (value.trim() === '' ? '请输入账号。' : '')],
  displayName: ['Rowan', (value) => (value.trim() === '' ? '请输入名字。' : '')]
})
const accountName = computed(() =>
  currentAccount.value === 'rowan' ? creationForm.value.displayName.trim() : 'Jia Lin'
)
const username = computed(() =>
  currentAccount.value === 'rowan' ? creationForm.value.username.trim() : simulatedAccountUsername
)
const avatarInitial = computed(() => accountName.value.charAt(0).toUpperCase())
const moreMethodsOrigin = computed(() => previousNavigation.value.screen)
const showSignInBrand = computed(() => screen.value === 'login' || screen.value === 'moreMethods')
const showBack = computed(() => screen.value !== 'moreMethods' && (screen.value !== 'login' || passwordMode.value))
const accountMethodsMode = computed<AccountMethodsMode | null>(() => {
  if (screen.value === 'methods') return 'methods'
  if (screen.value === 'addMethod') return 'add'
  if (screen.value === 'removeMethod') return 'remove'
  return null
})

function navigate(next: Screen, password = false) {
  navigationHistory.value.push({ screen: screen.value, passwordMode: passwordMode.value })
  screen.value = next
  passwordMode.value = password
}

function goBack() {
  const previous = navigationHistory.value.pop()
  screen.value = previous?.screen ?? 'login'
  passwordMode.value = previous?.passwordMode ?? false
}

function openPassword() {
  navigate(
    screen.value === 'moreMethods' ? (moreMethodsOrigin.value === 'verify' ? 'verify' : 'login') : screen.value,
    true
  )
}

function enterConsent() {
  // Completed account operations stay committed when returning from consent.
  navigationHistory.value = [{ screen: 'login', passwordMode: false }]
  screen.value = 'consent'
  passwordMode.value = false
}

function showScreen(value: string | null) {
  const next = screens.find((item) => item.value === value)
  if (next == null) return
  screen.value = next.value
  passwordMode.value = false
  const parents: Record<Screen, Screen[]> = {
    login: [],
    moreMethods: ['login'],
    waiting: ['login'],
    choose: ['login'],
    profile: ['login', 'choose'],
    verify: ['login', 'choose'],
    link: ['login', 'choose', 'verify'],
    consent: ['login'],
    methods: [],
    addMethod: ['methods'],
    removeMethod: ['methods']
  }
  navigationHistory.value = parents[next.value].map((parent) => ({ screen: parent, passwordMode: false }))
  if (next.value === 'consent') currentAccount.value ??= 'jia'
}

function authenticate(provider: ProviderName, result = authenticationResult.value) {
  if (screen.value === 'addMethod') {
    pendingProvider.value = provider
    screen.value = 'methods'
    navigationHistory.value = []
    return
  }

  if (screen.value === 'verify' || (screen.value === 'moreMethods' && moreMethodsOrigin.value === 'verify')) {
    navigate(result === 'bound' ? 'link' : 'choose')
    return
  }

  pendingProvider.value = provider
  if (result === 'unbound') {
    navigate('choose')
  } else {
    currentAccount.value = 'jia'
    enterConsent()
  }
}

function startProviderVerification(provider: ProviderName) {
  providerDialogProvider.value = provider
  providerDialogVisible.value = true
}

function cancelProviderDialog() {
  providerDialogVisible.value = false
  if (screen.value !== 'waiting') navigate('waiting')
}

function cancelVerification() {
  if (verificationOrigin.value === 'addMethod') {
    openAccountMethods()
    return
  }
  screen.value = 'login'
  passwordMode.value = false
  navigationHistory.value = []
}

function openAccountMethods() {
  screen.value = 'methods'
  navigationHistory.value = []
}

function openAddMethod() {
  screen.value = 'addMethod'
  navigationHistory.value = [{ screen: 'methods', passwordMode: false }]
}

function openRemoveMethod(provider: ProviderName) {
  removalProvider.value = provider
  screen.value = 'removeMethod'
  navigationHistory.value = [{ screen: 'methods', passwordMode: false }]
}

function confirmRemoveMethod() {
  if (!removedProviders.value.includes(removalProvider.value)) removedProviders.value.push(removalProvider.value)
  openAccountMethods()
}

function continueProviderDialog(result: AuthenticationResult) {
  const provider = providerDialogProvider.value
  providerDialogVisible.value = false
  if (screen.value === 'waiting') goBack()
  authenticate(provider, result)
}

function signOutAndChoose() {
  currentAccount.value = null
  screen.value = 'login'
  passwordMode.value = false
  navigationHistory.value = []
}

function submitPassword(payload: PasswordSignInPayload) {
  if (screen.value === 'verify') {
    navigate('link')
  } else {
    currentAccount.value = payload.username.trim().toLowerCase() === 'rowan' ? 'rowan' : 'jia'
    finishAuthorization(true, true)
  }
  passwordMode.value = false
}

function createAccount() {
  if (screen.value === 'choose') {
    creationForm.value.username = 'rowan'
    creationForm.value.displayName = 'Rowan'
    avatarChoice.value = 'provider'
  }
  creationForm.value.username = creationForm.value.username.trim()
  creationForm.value.displayName = creationForm.value.displayName.trim()
  currentAccount.value = 'rowan'
  enterConsent()
}

function confirmLink() {
  currentAccount.value = 'jia'
  enterConsent()
}

function finishAuthorization(allowed: boolean, fromPassword = false) {
  returnOutcome.value = allowed ? 'allowed' : 'denied'
  returnFromPassword.value = fromPassword
  settingsVisible.value = false
}

function resetDemo() {
  screen.value = 'login'
  currentAccount.value = null
  authenticationResult.value = 'bound'
  pendingProvider.value = 'github'
  passwordMode.value = false
  returnOutcome.value = null
  returnFromPassword.value = false
  navigationHistory.value = []
  creationForm.value.username = 'rowan'
  creationForm.value.displayName = 'Rowan'
  avatarChoice.value = 'provider'
  providerDialogVisible.value = false
  providerDialogProvider.value = 'wechat'
  settingsVisible.value = false
  removalProvider.value = 'github'
  removedProviders.value = []
}
</script>

<template>
  <PrototypeDestination
    v-if="returnOutcome != null"
    :allowed="returnOutcome === 'allowed'"
    :from-password="returnFromPassword"
    :display-name="accountName"
    :username="username"
    @restart="resetDemo"
  />
  <main
    v-else
    class="prototype-page relative flex min-h-screen w-full flex-col items-center justify-center bg-[#eff3fd] bg-center bg-cover bg-no-repeat p-4 tablet:p-0"
    :style="{ backgroundImage: 'url(' + pcBackgroundUrl + ')' }"
  >
    <div class="absolute top-3 right-3 z-10">
      <UIDropdown v-model:visible="settingsVisible" trigger="click" placement="bottom-end">
        <template #trigger><UIButton type="white" size="small" icon="setting">Demo 设置</UIButton></template>
        <div class="flex w-76 flex-col gap-4 p-4">
          <div>
            <h2 class="m-0 text-xl font-medium text-title">仅供评审的模拟条件</h2>
            <p class="m-0 mt-1 text-xs text-hint-1">以下设置不属于正式用户流程，不会登录真实账号。</p>
          </div>
          <label class="flex flex-col gap-1 text-hint-1">
            预览正式页面
            <UISelect :value="screen" @update:value="showScreen">
              <UISelectOption v-for="item in screens" :key="item.value" :value="item.value">{{
                item.label
              }}</UISelectOption>
            </UISelect>
          </label>
          <div class="flex flex-col gap-1">
            <span class="text-hint-1">模拟账号中心登录状态</span>
            <UIButtonGroup
              type="text"
              variant="secondary"
              :value="currentAccount ?? 'none'"
              @update:value="(value) => (currentAccount = value === 'none' ? null : 'jia')"
            >
              <UIButtonGroupItem value="none">未登录</UIButtonGroupItem>
              <UIButtonGroupItem value="jia">已登录 Jia</UIButtonGroupItem>
            </UIButtonGroup>
          </div>
          <label class="flex flex-col gap-1 text-hint-1">
            模拟第三方认证结果
            <UISelect
              :value="authenticationResult"
              @update:value="(value) => (authenticationResult = value === 'unbound' ? 'unbound' : 'bound')"
            >
              <UISelectOption value="bound">已有账号 · Jia</UISelectOption>
              <UISelectOption value="unbound">未绑定的身份 · Rowan</UISelectOption>
            </UISelect>
          </label>
          <p class="m-0 text-xs text-hint-1">
            允许或拒绝访问后，正式流程会直接返回产品；本 Demo 用单独标注的产品示意承接。
          </p>
          <UIButton type="white" @click="resetDemo">重置预览</UIButton>
        </div>
      </UIDropdown>
    </div>
    <PrototypeAccountMethods
      v-if="accountMethodsMode != null"
      :mode="accountMethodsMode"
      :account-username="simulatedAccountUsername"
      :back-text="backText"
      :remove-provider="removalProvider"
      :removed-providers="removedProviders"
      @back="goBack"
      @sign-out="signOutAndChoose"
      @add="openAddMethod"
      @select="startProviderVerification"
      @remove="openRemoveMethod"
      @confirm-remove="confirmRemoveMethod"
    />
    <section
      v-else
      class="account-layout relative flex w-full max-w-250 flex-col items-stretch justify-center rounded-[16px] bg-white/80 py-16 tablet:h-150 tablet:flex-row tablet:py-18"
      style="box-shadow: 0 16px 32px -12px rgba(64, 186, 196, 0.18)"
    >
      <h1 class="absolute left-6 top-6 m-0 text-[26px]/9 text-title tablet:left-15 tablet:top-8">
        {{
          (screen === 'login' && !passwordMode) || (screen === 'moreMethods' && moreMethodsOrigin === 'login')
            ? '登录'
            : 'XBuilder 账号'
        }}
      </h1>
      <div
        class="illustration hidden flex-1 border-r border-[#e0e7ef] bg-center bg-[length:472px] bg-no-repeat tablet:block"
        :style="{ backgroundImage: 'url(' + pcIllustrationUrl + ')' }"
      ></div>
      <div class="flex min-h-0 min-w-0 flex-1 flex-col items-center justify-center">
        <div
          class="account-form w-full max-w-125 px-6 tablet:px-[85px]"
          :class="screen !== 'login' ? 'tablet:max-h-full tablet:overflow-y-auto' : null"
        >
          <div
            v-if="showSignInBrand"
            class="flex flex-col items-center"
            :class="screen === 'moreMethods' ? 'mb-5' : 'mb-12'"
          >
            <img :src="logoUrl" alt="XBuilder" class="mb-3" :class="screen === 'moreMethods' ? 'w-14' : 'w-18'" />
            <h2 class="m-0 text-[24px]/7 font-semibold text-title">
              {{
                screen === 'moreMethods'
                  ? moreMethodsOrigin === 'verify'
                    ? '其他验证方式'
                    : '其他登录方式'
                  : 'XBuilder'
              }}
            </h2>
          </div>
          <div v-if="showBack" class="mb-2">
            <a
              href="#"
              class="inline-flex items-center gap-1 text-lg/6 text-grey-800 no-underline transition-colors duration-200 hover:text-[#0aa5be]"
              @click.prevent="goBack"
            >
              <svg
                class="rotate-180"
                width="16"
                height="16"
                viewBox="0 0 16 16"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                aria-hidden="true"
              >
                <path
                  d="M6.33325 4L10.3333 8L6.33325 12"
                  stroke="currentColor"
                  stroke-width="1.07"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
              {{ backText }}
            </a>
          </div>
          <template v-if="screen === 'login'">
            <div v-if="currentAccount != null" class="flex flex-col gap-5">
              <PrototypeIdentity centered :name="accountName" :initial="avatarInitial" />
              <UIFullWidthButton primary @click="enterConsent">继续使用当前账号</UIFullWidthButton>
              <UIFullWidthButton @click="signOutAndChoose">切换其它账号登录</UIFullWidthButton>
            </div>
            <PasswordSection
              v-else-if="passwordMode"
              :is-submitting="false"
              :retry-after="null"
              @submit="submitPassword"
            />
            <PrototypeMethods v-else @select="startProviderVerification" @more="navigate('moreMethods')" />
          </template>

          <PrototypeMethods
            v-else-if="screen === 'moreMethods'"
            expanded
            :verify="moreMethodsOrigin === 'verify'"
            :back-text="backText"
            @select="startProviderVerification"
            @password="openPassword"
            @back="goBack"
          />

          <div v-else-if="screen === 'waiting'" class="flex flex-col gap-4">
            <h2 class="m-0 text-2xl font-semibold text-title">等待验证</h2>
            <PrototypeIdentity
              v-if="verificationOrigin === 'addMethod'"
              heading="当前账号"
              name="Jia Lin"
              :username="simulatedAccountUsername"
              initial="J"
              tone="yellow"
            />
            <p class="m-0 text-base text-grey-800">请在 {{ providerNames[providerDialogProvider] }} 完成验证。</p>
            <UIFullWidthButton
              v-radar="{ name: 'refresh-verification-button', desc: 'Check the simulated verification result' }"
              primary
              @click="providerDialogVisible = true"
            >
              <span class="inline-flex items-center gap-2"><UIIcon type="rotate" class="h-5 w-5" />刷新状态</span>
            </UIFullWidthButton>
            <UIFullWidthButton
              v-radar="{ name: 'cancel-verification-button', desc: 'Cancel the current account operation' }"
              @click="cancelVerification"
            >
              {{ verificationOrigin === 'addMethod' ? '取消绑定' : '取消登录' }}
            </UIFullWidthButton>
          </div>

          <div v-else-if="screen === 'choose'" class="flex flex-col gap-4">
            <h2 class="m-0 text-2xl font-semibold text-title">创建或绑定账号</h2>
            <div>
              <PrototypeIdentity
                heading="默认使用你的头像和昵称信息"
                :platform="providerNames[pendingProvider]"
                name="Rowan"
                initial="R"
                tone="purple"
              />
              <a
                v-radar="{ name: 'customize-profile-link', desc: 'Customize the new account profile' }"
                href="#"
                class="mt-2 inline-flex w-fit text-xs text-hint-2 no-underline hover:text-primary-600"
                @click.prevent="navigate('profile')"
              >
                自定义账号、名字和头像
              </a>
            </div>
            <UIFullWidthButton primary @click="createAccount">创建新账号</UIFullWidthButton>
            <UIFullWidthButton @click="navigate('verify')">绑定到已有账号</UIFullWidthButton>
          </div>

          <UIForm v-else-if="screen === 'profile'" :form="creationForm" @submit="createAccount">
            <h2 class="m-0 mb-3 text-2xl font-semibold text-title">自定义新账号信息</h2>
            <div class="mt-2">
              <UIFormItem label="账号" path="username"
                ><UITextInput v-model:value="creationForm.value.username" color="white" size="large"
              /></UIFormItem>
              <UIFormItem label="名字" path="displayName" class="mt-2!"
                ><UITextInput v-model:value="creationForm.value.displayName" color="white" size="large"
              /></UIFormItem>
              <div class="mt-2">
                <div class="mb-2 text-hint-1">头像</div>
                <UIRadioGroup v-model:value="avatarChoice" class="flex flex-wrap gap-4">
                  <UIRadio value="provider"
                    ><span class="inline-flex items-center gap-2"
                      ><span
                        class="flex h-10 w-10 items-center justify-center rounded-full text-base"
                        :class="providerAvatarClasses[pendingProvider]"
                        >R</span
                      >{{ providerNames[pendingProvider] }}头像</span
                    ></UIRadio
                  >
                  <UIRadio value="default"
                    ><span class="inline-flex items-center gap-2"
                      ><span
                        class="flex h-10 w-10 items-center justify-center rounded-full bg-turquoise-300 text-base text-turquoise-700"
                        >?</span
                      >默认头像</span
                    ></UIRadio
                  >
                </UIRadioGroup>
              </div>
            </div>
            <UIFullWidthButton class="mt-4" primary html-type="submit">创建账号并继续</UIFullWidthButton>
          </UIForm>

          <div v-else-if="screen === 'verify'" class="flex flex-col gap-5">
            <h2 class="m-0 text-2xl font-semibold text-title">验证已有账号</h2>
            <PrototypeIdentity
              heading="待绑定身份"
              :platform="providerNames[pendingProvider]"
              name="Rowan"
              initial="R"
              tone="purple"
            />
            <PasswordSection v-if="passwordMode" :is-submitting="false" :retry-after="null" @submit="submitPassword" />
            <PrototypeMethods v-else verify @select="startProviderVerification" @more="navigate('moreMethods')" />
          </div>

          <div v-else-if="screen === 'link'" class="flex flex-col gap-4">
            <h2 class="m-0 text-2xl font-semibold text-title">要绑定此登录方式吗？</h2>
            <div class="flex flex-col gap-1">
              <PrototypeIdentity
                heading="待绑定身份"
                :platform="providerNames[pendingProvider]"
                name="Rowan"
                initial="R"
                tone="purple"
              />
              <PrototypeIdentity
                heading="要绑定的账号"
                name="Jia Lin"
                :username="simulatedAccountUsername"
                initial="J"
              />
            </div>
            <UIFullWidthButton primary @click="confirmLink">绑定并登录</UIFullWidthButton>
          </div>

          <div v-else-if="screen === 'consent'" class="flex flex-col gap-3">
            <section class="rounded-md bg-grey-300 px-4 py-3">
              <h2 class="m-0 mb-2 text-xl font-semibold text-title">XBuilder 请求以下权限：</h2>
              <PrototypePermissions :permissions="permissions" />
            </section>
            <PrototypeIdentity :name="accountName" :username="username" :initial="avatarInitial" />
            <UIFullWidthButton primary @click="finishAuthorization(true)">允许访问</UIFullWidthButton>
            <UIFullWidthButton @click="finishAuthorization(false)">拒绝访问</UIFullWidthButton>
          </div>
        </div>
      </div>
    </section>
  </main>
  <PrototypeProviderModal
    :visible="providerDialogVisible"
    :provider="providerDialogProvider"
    :result="authenticationResult"
    @continue="continueProviderDialog"
    @cancel="cancelProviderDialog"
  />
</template>
