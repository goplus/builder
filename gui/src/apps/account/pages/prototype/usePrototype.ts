import { computed, ref, watch } from 'vue'

import type { PasswordSignInPayload } from '@/apis/account'
import { useForm } from '@/components/ui'

import type { ProviderName } from './PrototypeMethods.vue'
import type { AccountMethodsMode } from './PrototypeAccountMethods.vue'
import {
  createDemoAccounts,
  productNames,
  providerDetails,
  providersByRegion,
  type AccountId,
  type AuthenticationResult,
  type LoginRegion,
  type ProductId
} from './model'

type Screen =
  | 'login'
  | 'accountLogin'
  | 'waiting'
  | 'switchAccount'
  | 'choose'
  | 'profile'
  | 'verify'
  | 'link'
  | 'consent'
  | 'methods'
  | 'addMethod'
  | 'removeVerify'
  | 'removeMethod'
type NavigationEntry = { screen: Screen; passwordMode: boolean }
type Grants = Record<AccountId, ProductId[]>

const grantsStorageKey = 'builder-account-demo-grants'
function readGrants(): Grants {
  const grants: Grants = { jia: [], alex: [], rowan: [] }
  try {
    const stored = JSON.parse(localStorage.getItem(grantsStorageKey) ?? 'null')
    for (const id of ['jia', 'alex', 'rowan'] as const) {
      if (Array.isArray(stored?.[id]) && stored[id].includes('xatom')) grants[id] = ['xatom']
    }
  } catch {
    // The Demo also works when browser storage is unavailable.
  }
  return grants
}

export function usePrototype() {
  const screens: { value: Screen; label: string }[] = [
    { value: 'login', label: 'H01 登录' },
    { value: 'accountLogin', label: 'H01 选择其他登录方式 · 账号窗口' },
    { value: 'waiting', label: 'H02 等待验证' },
    { value: 'switchAccount', label: 'H03 切换账号' },
    { value: 'choose', label: 'H04 创建或绑定账号' },
    { value: 'profile', label: 'H05 自定义新账号信息' },
    { value: 'verify', label: 'H07 验证账号' },
    { value: 'link', label: 'H08 确认绑定' },
    { value: 'methods', label: 'H09 已绑定的账号' },
    { value: 'addMethod', label: 'H10 绑定第三方账号' },
    { value: 'removeVerify', label: 'H07 移除前验证 · 场景 42' },
    { value: 'removeMethod', label: 'H11 确认解绑' },
    { value: 'consent', label: 'H13 确认授权 · XAtom' }
  ]
  const screen = ref<Screen>('login')
  const product = ref<ProductId>('xbuilder')
  const region = ref<LoginRegion>('domestic')
  const availableProviders = computed(() => providersByRegion[region.value])
  const accounts = ref(createDemoAccounts())
  const currentAccount = ref<AccountId | null>(null)
  const productSessions = ref<Record<ProductId, AccountId | null>>({ xbuilder: null, xatom: null })
  const grants = ref(readGrants())
  const authenticationResult = ref<AuthenticationResult>('jia')
  const pendingProvider = ref<ProviderName>('wechat')
  const passwordMode = ref(false)
  const settingsVisible = ref(false)
  const avatarChoice = ref<string | null>('provider')
  const returnOutcome = ref<'allowed' | 'denied' | null>(null)
  const providerDialogVisible = ref(false)
  const providerDialogProvider = ref<ProviderName>('wechat')
  const authenticationSource = ref('微信')
  const removalProvider = ref<ProviderName>('github')
  const removalProof = ref<{ account: AccountId; provider: ProviderName } | null>(null)
  const switchTarget = ref<AccountId | null>(null)
  const linkTarget = ref<AccountId>('jia')
  const linkPurpose = ref<'login' | 'add'>('login')
  const notice = ref<string | null>(null)
  const navigationHistory = ref<NavigationEntry[]>([])
  const creationForm = useForm({
    username: ['rowan', (value) => (value.trim() === '' ? '请输入账号。' : '')],
    displayName: ['Rowan', (value) => (value.trim() === '' ? '请输入名字。' : '')]
  })
  const permissions = ['查看你的账号资料', '修改你的账号资料'] as const
  const productName = computed(() => productNames[product.value])
  const account = computed(() => accounts.value[currentAccount.value ?? 'jia'])
  const targetAccount = computed(() => accounts.value[switchTarget.value ?? 'alex'])
  const bindingAccount = computed(() => accounts.value[linkTarget.value])
  const destinationAccount = computed(
    () => accounts.value[productSessions.value[product.value] ?? currentAccount.value ?? 'jia']
  )
  const hasGrant = computed(
    () =>
      product.value === 'xbuilder' ||
      (currentAccount.value != null && grants.value[currentAccount.value].includes(product.value))
  )
  const isProductPage = computed(() => screen.value === 'login' && !passwordMode.value)
  const previousNavigation = computed<NavigationEntry>(
    () => navigationHistory.value[navigationHistory.value.length - 1] ?? { screen: 'login', passwordMode: false }
  )
  const verificationOrigin = computed(() => previousNavigation.value.screen)
  const backDestinations: Record<Screen, string> = {
    login: '登录首页',
    accountLogin: '其他登录方式',
    waiting: '等待验证',
    switchAccount: '切换账号',
    choose: '创建或绑定账号',
    profile: '自定义新账号信息',
    verify: '验证已有账号',
    link: '确认绑定',
    consent: '确认授权',
    methods: '已有登录方式',
    addMethod: '添加登录方式',
    removeVerify: '移除前验证',
    removeMethod: '移除确认'
  }
  const backText = computed(() => {
    if (screen.value === 'methods') return `返回 ${productName.value}`
    if (screen.value === 'switchAccount') return '改用其他登录方式'
    const previous = previousNavigation.value
    if (previous.passwordMode)
      return previous.screen === 'login' || previous.screen === 'accountLogin' ? '返回账号密码登录' : '返回账号密码验证'
    return `返回${backDestinations[previous.screen]}`
  })
  const accountMethodsMode = computed<AccountMethodsMode | null>(() => {
    if (screen.value === 'methods') return 'methods'
    if (screen.value === 'addMethod') return 'add'
    if (screen.value === 'removeMethod') return 'remove'
    return null
  })
  const removableProviders = computed(() =>
    availableProviders.value.filter((provider) => account.value.methods.some((method) => method.provider === provider))
  )

  watch(
    grants,
    (value) => {
      try {
        localStorage.setItem(grantsStorageKey, JSON.stringify(value))
      } catch {
        /* Storage is optional for the Demo. */
      }
    },
    { deep: true }
  )

  function navigate(next: Screen, password = false) {
    notice.value = null
    navigationHistory.value.push({ screen: screen.value, passwordMode: passwordMode.value })
    screen.value = next
    passwordMode.value = password
  }

  function goBack() {
    notice.value = null
    if (screen.value === 'methods') {
      returnToProduct()
      return
    }
    if (screen.value === 'removeMethod' || (screen.value === 'removeVerify' && !passwordMode.value)) {
      openAccountMethods()
      return
    }
    if (screen.value === 'switchAccount') {
      switchTarget.value = null
      screen.value = 'accountLogin'
      passwordMode.value = false
      navigationHistory.value = [{ screen: 'login', passwordMode: false }]
      return
    }
    const previous = navigationHistory.value.pop()
    screen.value = previous?.screen ?? 'login'
    passwordMode.value = previous?.passwordMode ?? false
  }

  function openPassword() {
    navigate(screen.value, true)
  }

  function finishAuthorization(allowed: boolean) {
    if (allowed && currentAccount.value != null) {
      if (!hasGrant.value) grants.value[currentAccount.value].push(product.value)
      productSessions.value[product.value] = currentAccount.value
    } else productSessions.value[product.value] = null
    returnOutcome.value = allowed ? 'allowed' : 'denied'
    settingsVisible.value = false
    navigationHistory.value = []
  }

  function authorize() {
    passwordMode.value = false
    if (currentAccount.value == null) return
    if (hasGrant.value) {
      finishAuthorization(true)
      return
    }
    screen.value = 'consent'
    navigationHistory.value = [{ screen: 'login', passwordMode: false }]
  }

  function acceptAccount(id: AccountId) {
    if (currentAccount.value != null && currentAccount.value !== id) {
      switchTarget.value = id
      navigate('switchAccount')
      return
    }
    currentAccount.value = id
    authorize()
  }

  function confirmSwitch() {
    if (switchTarget.value == null) return
    currentAccount.value = switchTarget.value
    switchTarget.value = null
    authorize()
  }

  function chooseOtherAccount() {
    navigate('accountLogin')
  }

  function showScreen(value: string | null) {
    const next = screens.find((item) => item.value === value)
    if (next == null) return
    notice.value = null
    returnOutcome.value = null
    screen.value = next.value
    passwordMode.value = false
    removalProof.value = null
    linkPurpose.value = 'login'
    const parents: Partial<Record<Screen, Screen[]>> = {
      accountLogin: ['login'],
      waiting: ['login'],
      switchAccount: ['login', 'accountLogin'],
      choose: ['login'],
      profile: ['login', 'choose'],
      verify: ['login', 'choose'],
      link: ['login', 'choose', 'verify'],
      consent: ['login'],
      methods: ['login'],
      addMethod: ['methods'],
      removeVerify: ['methods'],
      removeMethod: ['methods']
    }
    navigationHistory.value = (parents[next.value] ?? []).map((parent) => ({ screen: parent, passwordMode: false }))
    if (['methods', 'addMethod', 'removeVerify', 'removeMethod', 'consent'].includes(next.value))
      currentAccount.value ??= 'jia'
    if (next.value === 'switchAccount') {
      currentAccount.value = 'jia'
      switchTarget.value = 'alex'
      authenticationSource.value = 'Google'
    }
    if (next.value === 'consent') product.value = 'xatom'
    if (next.value === 'removeMethod' || next.value === 'removeVerify') {
      removalProvider.value =
        account.value.methods.find((method) => method.provider === 'github')?.provider ??
        account.value.methods[0]?.provider ??
        'github'
      if (next.value === 'removeMethod' && currentAccount.value != null)
        removalProof.value = { account: currentAccount.value, provider: removalProvider.value }
    }
  }

  function authenticate(provider: ProviderName, result: AuthenticationResult) {
    notice.value = null
    authenticationSource.value = providerDetails[provider].label
    if (screen.value === 'removeVerify') {
      if (result !== currentAccount.value || !removableProviders.value.includes(provider)) {
        notice.value = '验证的账号与当前账号不一致，请使用当前账号已有的登录方式重试。'
        return
      }
      removalProof.value = { account: result, provider: removalProvider.value }
      screen.value = 'removeMethod'
      passwordMode.value = false
      return
    }
    if (screen.value === 'verify') {
      if (result === 'unbound') {
        notice.value = '此登录方式尚未绑定 XBuilder 账号，请换一种方式验证。'
        return
      }
      linkTarget.value = result
      navigate('link')
      return
    }
    if (screen.value === 'addMethod') {
      if (result === currentAccount.value) {
        notice.value = '此登录方式已绑定到当前账号。'
        return
      }
      if (result !== 'unbound') {
        notice.value = '此登录方式已绑定到其他 XBuilder 账号，请换一个第三方账号。'
        return
      }
      if (account.value.methods.some((method) => method.provider === provider)) {
        notice.value = '已绑定此平台的登录方式，请选择其他平台。'
        return
      }
      pendingProvider.value = provider
      linkTarget.value = currentAccount.value ?? 'jia'
      linkPurpose.value = 'add'
      navigate('link')
      return
    }
    pendingProvider.value = provider
    if (result === 'unbound') {
      linkPurpose.value = 'login'
      navigate('choose')
    } else acceptAccount(result)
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
    const origin = verificationOrigin.value
    if (origin === 'addMethod' || origin === 'removeVerify') {
      openAccountMethods()
      return
    }
    goBack()
  }

  function openAccountMethods() {
    notice.value = null
    returnOutcome.value = null
    currentAccount.value ??= 'jia'
    screen.value = 'methods'
    passwordMode.value = false
    removalProof.value = null
    navigationHistory.value = []
  }

  function returnToProduct() {
    removalProof.value = null
    screen.value = 'login'
    passwordMode.value = false
    navigationHistory.value = []
  }

  function openAddMethod() {
    navigate('addMethod')
  }

  function openRemoveMethod(provider: ProviderName) {
    removalProvider.value = provider
    removalProof.value = null
    navigate('removeVerify')
  }

  function confirmRemoveMethod() {
    const proof = removalProof.value
    if (proof == null || proof.account !== currentAccount.value || proof.provider !== removalProvider.value) {
      openRemoveMethod(removalProvider.value)
      return
    }
    if (account.value.methods.length < 2) {
      openAccountMethods()
      notice.value = '至少保留一种可用的登录方式。'
      return
    }
    account.value.methods = account.value.methods.filter((method) => method.provider !== removalProvider.value)
    openAccountMethods()
    notice.value = `已移除${providerDetails[removalProvider.value].label}登录方式。`
  }

  function continueProviderDialog(result: AuthenticationResult) {
    providerDialogVisible.value = false
    if (screen.value === 'waiting') goBack()
    authenticate(providerDialogProvider.value, result)
  }

  function signOut() {
    currentAccount.value = null
    productSessions.value[product.value] = null
    startProduct(product.value)
  }

  function submitPassword(payload: PasswordSignInPayload) {
    notice.value = null
    authenticationSource.value = '密码'
    const id = (Object.keys(accounts.value) as AccountId[]).find(
      (key) => accounts.value[key].username === payload.username.trim()
    )
    if (id == null) {
      notice.value = '未找到此账号，请检查用户名。'
      return
    }
    if (screen.value === 'removeVerify') {
      if (id !== currentAccount.value) {
        notice.value = '请验证当前 XBuilder 账号，不能使用其他账号移除登录方式。'
        return
      }
      removalProof.value = { account: id, provider: removalProvider.value }
      screen.value = 'removeMethod'
    } else if (screen.value === 'verify') {
      linkTarget.value = id
      navigate('link')
    } else acceptAccount(id)
    passwordMode.value = false
  }

  function createAccount() {
    if (screen.value === 'choose') {
      creationForm.value.username = 'rowan'
      creationForm.value.displayName = 'Rowan'
      avatarChoice.value = 'provider'
    }
    const name = creationForm.value.displayName.trim()
    const username = creationForm.value.username.trim()
    if (Object.values(accounts.value).some((item) => item.id !== 'rowan' && item.username === username)) {
      notice.value = '此用户名已被使用，请换一个。'
      return
    }
    accounts.value.rowan = {
      id: 'rowan',
      name,
      username,
      initial: avatarChoice.value === 'default' ? '?' : name.charAt(0).toUpperCase(),
      tone: avatarChoice.value === 'default' ? 'turquoise' : 'purple',
      methods: [{ provider: pendingProvider.value, identity: 'Rowan', boundAt: '刚刚' }]
    }
    grants.value.rowan = []
    acceptAccount('rowan')
  }

  function confirmLink() {
    const target = accounts.value[linkTarget.value]
    if (!target.methods.some((method) => method.provider === pendingProvider.value))
      target.methods.push({ provider: pendingProvider.value, identity: 'Rowan', boundAt: '刚刚' })
    if (linkPurpose.value === 'add') {
      openAccountMethods()
      notice.value = '已添加登录方式。'
      return
    }
    acceptAccount(linkTarget.value)
  }

  function startProduct(value: ProductId) {
    product.value = value
    screen.value = 'login'
    passwordMode.value = false
    returnOutcome.value = null
    notice.value = null
    removalProof.value = null
    switchTarget.value = null
    providerDialogVisible.value = false
    navigationHistory.value = []
    settingsVisible.value = false
  }

  function setCurrentAccount(value: string | null) {
    currentAccount.value = value === 'jia' || value === 'alex' || value === 'rowan' ? value : null
    removalProof.value = null
    notice.value = null
  }

  function setRegion(value: string | null) {
    region.value = value === 'overseas' ? 'overseas' : 'domestic'
    if (screen.value === 'waiting') goBack()
    providerDialogVisible.value = false
    settingsVisible.value = false
  }

  function setGrant(allowed: boolean) {
    if (currentAccount.value == null) return
    grants.value[currentAccount.value] = allowed ? ['xatom'] : []
  }

  function resetDemo() {
    accounts.value = createDemoAccounts()
    currentAccount.value = null
    productSessions.value = { xbuilder: null, xatom: null }
    grants.value = { jia: [], alex: [], rowan: [] }
    authenticationResult.value = 'jia'
    region.value = 'domestic'
    pendingProvider.value = 'wechat'
    avatarChoice.value = 'provider'
    creationForm.value.username = 'rowan'
    creationForm.value.displayName = 'Rowan'
    startProduct('xbuilder')
  }

  return {
    screens,
    screen,
    product,
    productName,
    region,
    availableProviders,
    accounts,
    currentAccount,
    account,
    targetAccount,
    bindingAccount,
    destinationAccount,
    authenticationResult,
    pendingProvider,
    passwordMode,
    settingsVisible,
    avatarChoice,
    returnOutcome,
    providerDialogVisible,
    providerDialogProvider,
    removalProvider,
    notice,
    creationForm,
    permissions,
    hasGrant,
    isProductPage,
    authenticationSource,
    verificationOrigin,
    backText,
    accountMethodsMode,
    removableProviders,
    linkPurpose,
    navigate,
    goBack,
    openPassword,
    authorize,
    finishAuthorization,
    confirmSwitch,
    chooseOtherAccount,
    showScreen,
    startProviderVerification,
    cancelProviderDialog,
    cancelVerification,
    openAccountMethods,
    openAddMethod,
    openRemoveMethod,
    confirmRemoveMethod,
    continueProviderDialog,
    signOut,
    submitPassword,
    createAccount,
    confirmLink,
    startProduct,
    setCurrentAccount,
    setRegion,
    setGrant,
    resetDemo
  }
}
