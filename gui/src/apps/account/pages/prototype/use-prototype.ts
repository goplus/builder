import { computed, getCurrentScope, onScopeDispose, reactive } from 'vue'
import {
  environments,
  getProvider,
  referenceStates,
  scenes,
  type AttemptStatus,
  type Environment,
  type ProviderName,
  type ProviderResult,
  type Purpose,
  type Screen
} from './data'

type Account = 'jia' | 'alex' | 'rowan'
type AssistantScreen = 'pair' | 'resume' | 'result' | null
type LoginMethod = { provider: ProviderName; identity: string; date: string }

function initialState() {
  return {
    screen: 'login' as Screen,
    environment: 'mini' as Environment,
    role: 'origin' as 'origin' | 'assistant',
    assistant: null as AssistantScreen,
    scene: '07',
    reference: 'F01-01',
    account: null as Account | null,
    chooseOtherAccount: false,
    target: 'jia' as Account,
    fixedTarget: false,
    operation: 'login' as 'login' | 'bind' | 'unlink',
    purpose: 'login' as Purpose,
    provider: 'github' as ProviderName,
    pendingProvider: 'wechat' as ProviderName,
    providerResult: 'bound' as ProviderResult,
    dialogVisible: false,
    dialogActor: 'origin' as 'origin' | 'assistant',
    attempt: 'pending' as AttemptStatus,
    code: 'VFKQ WXRP',
    enteredCode: '',
    codeError: '',
    attemptsRemaining: 3,
    generation: 0,
    copied: false,
    codeCopied: false,
    copyFailed: false,
    localAttempt: false,
    lostCode: false,
    lostCaller: false,
    linkExpired: false,
    providerDisabled: false,
    unsupported: false,
    isOAuth: true,
    existingGrant: false,
    extraScope: false,
    product: 'XAtom',
    notice: '',
    committed: '',
    username: 'rowan',
    displayName: 'Rowan',
    avatar: 'default',
    customize: false,
    usernameError: '',
    displayNameError: '',
    passwordUsername: '',
    password: '',
    showPassword: false,
    passwordError: '',
    outcome: 'allowed' as 'allowed' | 'denied' | 'cancelled',
    terminalTitle: '本次请求已过期',
    terminalDescription: '请回到 XAtom 重新发起登录。',
    canReturn: true,
    helperInvalid: false,
    methods: [
      { provider: 'wechat', identity: '林嘉', date: '2026年1月18日' },
      { provider: 'github', identity: 'jia-dev', date: '2026年6月8日' },
      { provider: 'qq', identity: 'Jia', date: '2026年8月21日' }
    ] as LoginMethod[],
    removeProvider: 'github' as ProviderName,
    history: [] as Screen[]
  }
}

export function usePrototype() {
  const state = reactive(initialState())
  let codeCopiedTimer: ReturnType<typeof setTimeout> | undefined
  function clearCodeCopyFeedback() {
    if (codeCopiedTimer != null) clearTimeout(codeCopiedTimer)
    codeCopiedTimer = undefined
    state.codeCopied = false
  }
  if (getCurrentScope() != null) onScopeDispose(clearCodeCopyFeedback)
  const isMini = computed(() => state.environment === 'mini' || state.environment === 'half')
  const isDesktop = computed(() => state.environment === 'desktop')
  const provider = computed(() => getProvider(state.provider))
  const pendingProvider = computed(() => getProvider(state.pendingProvider))
  const scene = computed(() => scenes.find((item) => item.id === state.scene) ?? scenes[0])
  const reference = computed(() => referenceStates.find((item) => item.key === state.reference) ?? referenceStates[0])
  const environmentName = computed(() => environments.find((item) => item.value === state.environment)!.label)
  const accountDetails = (account: Account | null) => {
    if (account === 'alex') return { name: 'Alex Chen', username: 'alex_c', initial: 'A' }
    if (account === 'rowan')
      return { name: state.displayName, username: state.username, initial: state.displayName.charAt(0).toUpperCase() }
    return { name: 'Jia Lin', username: 'lin_jia', initial: 'J' }
  }
  const account = computed(() => accountDetails(state.account))
  const target = computed(() => accountDetails(state.target))
  const originName = computed(() =>
    isMini.value ? 'XBuilder 主小程序' : state.environment === 'wechat' ? '微信内的原页面' : '原浏览器页面'
  )
  const helperName = computed(() => (state.provider === 'wechat' ? 'XBuilder 主小程序' : '系统浏览器'))
  const purposeText = computed(
    () =>
      ({
        login: '用于登录 XBuilder 账号。',
        verify: '用于验证已有的 XBuilder 账号，之后还需确认绑定。',
        bind: '用于验证待绑定的第三方账号，之后还需确认绑定。',
        unlink: '用于验证当前 XBuilder 账号，之后还需确认解绑。'
      })[state.purpose]
  )
  const cancelText = computed(() =>
    state.lostCaller
      ? '取消本次操作'
      : state.operation === 'bind'
        ? '取消绑定'
        : state.operation === 'unlink'
          ? '取消解绑'
          : '取消登录'
  )
  const titles: Record<Screen, string> = {
    login: '登录',
    password: '登录',
    choose: '创建或绑定账号',
    create: '创建新账号',
    verify: '验证账号',
    target: '选择要绑定的账号',
    switch: '要切换账号吗？',
    link: '确认绑定',
    consent: '确认授权',
    methods: '已绑定的账号',
    add: '绑定第三方账号',
    unlink: '确认解绑',
    launch: '在系统浏览器中验证',
    waiting: '等待完成验证',
    result: '使用本次验证结果？',
    recover: '请回到 XAtom 继续登录',
    terminal: '本次请求已过期',
    settings: '主小程序设置',
    destination: '已返回 XAtom'
  }
  const title = computed(() => {
    if (state.screen === 'terminal') return state.terminalTitle
    if (state.screen === 'password' && state.purpose !== 'login') return '验证账号'
    if (state.screen === 'launch' || state.screen === 'waiting') {
      if (state.localAttempt && state.attempt === 'pending') return '等待微信验证'
      if (state.lostCode) return '需要重新发起验证'
      if (state.attempt === 'expired') return '本次验证已过期'
      if (state.attempt === 'failed') return '验证未完成'
      if (state.attempt === 'cancelled') return '已取消验证'
      if (state.attempt === 'processing') return '正在处理验证结果'
      return `在${helperName.value}中验证`
    }
    if (state.screen === 'consent' && state.existingGrant) return `继续访问 ${state.product}`
    if (state.screen === 'recover') return `请回到 ${state.product} ${state.linkExpired ? '重新发起' : '继续'}登录`
    return titles[state.screen]
  })

  function navigate(screen: Screen) {
    if (state.screen !== screen) state.history.push(state.screen)
    state.screen = screen
    state.notice = ''
  }
  function back() {
    state.screen = state.history.pop() ?? (state.operation === 'login' ? 'login' : 'methods')
    state.notice = ''
    state.dialogVisible = false
  }
  function reset() {
    clearCodeCopyFeedback()
    Object.assign(state, initialState())
  }
  function chooseEnvironment(environment: Environment) {
    state.environment = environment
    state.role = 'origin'
  }
  function needsAssistance(name: ProviderName) {
    if (isMini.value) return name !== 'wechat'
    if (state.environment === 'mobile' || state.environment === 'native') return name === 'wechat'
    return state.environment === 'wechat' && name === 'google'
  }
  function startProvider(name: ProviderName) {
    clearCodeCopyFeedback()
    state.generation += 1
    state.code = ['VFKQ WXRP', 'HKMT JNPS', 'BRYN KWXT'][state.generation % 3]
    state.copied = false
    state.codeCopied = false
    state.copyFailed = false
    state.attemptsRemaining = 3
    state.localAttempt = false
    state.attempt = 'pending'
    state.assistant = null
    state.role = 'origin'
    state.enteredCode = ''
    state.codeError = ''
    state.lostCode = false
    state.provider = name
    state.purpose =
      state.screen === 'verify'
        ? state.operation === 'unlink'
          ? 'unlink'
          : 'verify'
        : state.screen === 'add'
          ? 'bind'
          : 'login'
    if (state.purpose === 'bind') state.pendingProvider = name
    state.providerResult = state.purpose === 'bind' ? 'unbound' : 'bound'
    state.notice = ''
    state.providerDisabled = false
    if (needsAssistance(name)) {
      state.assistant = 'pair'
      navigate('launch')
    } else {
      state.dialogActor = 'origin'
      state.dialogVisible = true
    }
  }
  function continueAccount() {
    state.history = []
    if (!state.isOAuth) state.screen = 'methods'
    else state.screen = state.lostCaller ? 'recover' : 'consent'
  }
  function consumeResult(result: ProviderResult) {
    if (state.purpose === 'login') {
      if (result === 'unbound') {
        state.pendingProvider = state.provider
        state.avatar = state.provider === 'wechat' ? 'default' : 'provider'
        navigate('choose')
      } else {
        state.target = result === 'other' ? 'alex' : 'jia'
        if (state.account != null && state.account !== state.target) navigate('switch')
        else {
          state.account = state.target
          continueAccount()
        }
      }
    } else if (state.purpose === 'bind') {
      if (result !== 'unbound') {
        state.screen = result === 'bound' ? 'methods' : 'add'
        state.notice =
          result === 'bound' ? '这个第三方账号已绑定到当前账号。' : '这个第三方账号已绑定，请选择其他第三方账号。'
      } else {
        state.fixedTarget = true
        state.target = state.account ?? 'jia'
        navigate('verify')
      }
    } else {
      const verifiedAccount = result === 'other' ? 'alex' : 'jia'
      if (result === 'unbound' || (state.fixedTarget && verifiedAccount !== state.target)) {
        state.screen = 'verify'
        state.notice = '未能验证目标账号，请使用该账号已有的登录方式重试。'
      } else {
        state.target = verifiedAccount
        navigate(state.operation === 'unlink' ? 'unlink' : 'link')
      }
    }
  }
  function finishProvider(result: ProviderResult) {
    state.dialogVisible = false
    state.providerResult = result
    if (state.dialogActor === 'assistant') {
      state.attempt = 'succeeded'
      state.assistant = 'result'
      state.screen = 'waiting'
    } else consumeResult(result)
  }
  function cancelProvider(failed = false) {
    state.dialogVisible = false
    if (state.dialogActor === 'assistant') {
      state.attempt = failed ? 'failed' : 'cancelled'
      state.assistant = 'result'
    } else state.notice = failed ? '验证未完成，请重试或改用其他方式。' : '已取消本次验证，可以重新选择登录方式。'
  }
  function showAssistant() {
    state.assistant ??= state.attempt === 'pending' ? 'pair' : 'result'
    state.role = 'assistant'
  }
  function pair() {
    if (state.attempt !== 'pending') return
    const normalized = state.enteredCode.replace(/\s/g, '').toUpperCase()
    if (normalized === '') {
      state.codeError = '请输入发起入口显示的校验码。'
      return
    }
    if (normalized !== state.code.replace(/\s/g, '')) {
      state.attemptsRemaining -= 1
      state.codeError =
        state.attemptsRemaining > 0
          ? `校验码不符，还可尝试 ${state.attemptsRemaining} 次。`
          : '尝试次数已用完，请回到发起入口重新发起验证。'
      if (state.attemptsRemaining <= 0) {
        state.attempt = 'expired'
        state.assistant = 'result'
      }
      return
    }
    state.codeError = ''
    state.attempt = 'paired'
    state.assistant = 'resume'
    resumeAssistant()
  }
  function resumeAssistant() {
    state.dialogActor = 'assistant'
    state.dialogVisible = true
  }
  function cancelAssistant() {
    state.dialogVisible = false
    state.attempt = 'cancelled'
    state.assistant = 'result'
  }
  function checkResult() {
    if (state.attempt === 'succeeded' && state.localAttempt) consumeResult(state.providerResult)
    else if (state.attempt === 'succeeded') navigate('result')
    else if (state.attempt === 'pending') state.notice = '尚未完成验证，请在协助入口继续。'
    else if (state.attempt === 'paired') state.notice = '已配对，请在协助入口完成第三方验证。'
    else if (state.attempt === 'processing') state.notice = '正在处理验证结果，请稍后再检查。'
    else state.notice = '本次验证未完成，请重新发起或改用其他方式。'
  }
  function useResult() {
    if (state.providerDisabled) {
      state.notice = '该登录方式已停用，请改用其他验证方式。'
      return
    }
    state.assistant = null
    consumeResult(state.providerResult)
  }
  function retry() {
    clearCodeCopyFeedback()
    if (state.localAttempt) {
      state.dialogActor = 'origin'
      state.dialogVisible = true
      return
    }
    state.generation += 1
    state.code = ['VFKQ WXRP', 'HKMT JNPS', 'BRYN KWXT'][state.generation % 3]
    state.enteredCode = ''
    state.codeError = ''
    state.attemptsRemaining = 3
    state.copied = false
    state.codeCopied = false
    state.copyFailed = false
    state.lostCode = false
    state.attempt = 'pending'
    state.assistant = 'pair'
    state.role = 'origin'
    state.screen = 'launch'
    state.notice = '已重新发起验证，请使用新链接和新校验码。'
  }
  async function copyLink(demoId: string | null = null) {
    try {
      const link = new URL(window.location.href)
      const demoOnly = link.searchParams.get('view') === 'demo'
      link.search = ''
      link.searchParams.set('page', 'F05')
      if (demoOnly) link.searchParams.set('view', 'demo')
      link.searchParams.set('assist', '1')
      link.searchParams.set('attempt', String(state.generation))
      link.searchParams.set('provider', state.provider)
      link.searchParams.set('purpose', state.purpose)
      link.searchParams.set('environment', state.environment)
      link.searchParams.set('operation', state.operation)
      link.searchParams.set('oauth', state.isOAuth ? '1' : '0')
      if (demoId != null) link.searchParams.set('demo', demoId)
      await navigator.clipboard.writeText(link.href)
      state.copied = true
      state.copyFailed = false
    } catch {
      state.copyFailed = true
    }
  }
  async function copyCode() {
    clearCodeCopyFeedback()
    try {
      await navigator.clipboard.writeText(state.code)
      state.codeCopied = true
      codeCopiedTimer = setTimeout(clearCodeCopyFeedback, 1600)
    } catch {
      state.codeCopied = false
    }
  }
  function bindExisting(fixed = false) {
    state.fixedTarget = fixed
    state.target = state.account ?? 'jia'
    state.purpose = 'verify'
    navigate(!fixed && state.account != null ? 'target' : 'verify')
  }
  function confirmLink() {
    if (!state.methods.some((method) => method.provider === state.pendingProvider)) {
      state.methods.push({
        provider: state.pendingProvider,
        identity: pendingProvider.value.identity,
        date: '2026年12月22日'
      })
    }
    state.committed = '账号绑定已完成。'
    if (state.operation === 'login') {
      state.account = state.target
      continueAccount()
    } else {
      state.screen = 'methods'
      state.history = []
      state.notice = '已绑定第三方账号。'
    }
  }
  function createAccount() {
    state.usernameError = /^[a-zA-Z][a-zA-Z0-9_-]{2,31}$/.test(state.username.trim())
      ? ''
      : '使用 3–32 位字母、数字、下划线或连字符，并以字母开头。'
    if (['admin', 'lin_jia', 'alex_c'].includes(state.username.trim().toLowerCase()))
      state.usernameError = '这个用户名已被占用，请换一个。'
    state.displayNameError = state.displayName.trim() === '' ? '请输入显示名。' : ''
    if (state.usernameError !== '' || state.displayNameError !== '') {
      state.customize = true
      return
    }
    state.username = state.username.trim()
    state.displayName = state.displayName.trim()
    state.account = 'rowan'
    state.committed = '新账号已创建。'
    continueAccount()
  }
  function openPassword() {
    if (state.screen === 'login') {
      state.purpose = 'login'
      state.fixedTarget = false
    } else state.purpose = state.operation === 'unlink' ? 'unlink' : 'verify'
    navigate('password')
    state.passwordError = ''
    state.password = ''
  }
  function submitPassword() {
    if ((!state.fixedTarget && state.passwordUsername.trim() === '') || state.password === '') {
      state.passwordError = '请输入用户名和密码。'
      if (state.fixedTarget) state.passwordError = '请输入密码。'
      return
    }
    if (state.password === 'error') {
      state.passwordError = '账号或密码验证失败，请重试。'
      return
    }
    if (state.purpose === 'login') {
      state.account = 'jia'
      continueAccount()
    } else {
      state.target = state.fixedTarget ? state.target : 'jia'
      navigate(state.operation === 'unlink' ? 'unlink' : 'link')
    }
    state.password = ''
  }
  function addMethod() {
    state.operation = 'bind'
    state.isOAuth = false
    state.fixedTarget = true
    state.target = state.account ?? 'jia'
    navigate('add')
  }
  function removeMethod(name: ProviderName) {
    if (state.methods.length < 2) {
      state.notice = '至少保留一个可用于登录的第三方账号，才能解绑。'
      return
    }
    state.operation = 'unlink'
    state.isOAuth = false
    state.fixedTarget = true
    state.target = state.account ?? 'jia'
    state.removeProvider = name
    state.purpose = 'unlink'
    navigate('verify')
  }
  function confirmUnlink() {
    if (state.methods.length < 2) {
      state.notice = '请先绑定其他可用于登录的第三方账号。'
      return
    }
    state.methods = state.methods.filter((method) => method.provider !== state.removeProvider)
    state.screen = 'methods'
    state.history = []
    state.notice = '已解除绑定。'
    state.committed = '解绑已完成。'
  }
  function finish(allowed: boolean) {
    if (state.lostCaller) {
      state.screen = 'recover'
      return
    }
    state.outcome = allowed ? 'allowed' : 'denied'
    state.screen = 'destination'
  }
  function cancel() {
    state.assistant = null
    if (state.operation !== 'login') {
      state.screen = 'methods'
      state.history = []
      state.notice = ''
      return
    }
    state.outcome = 'cancelled'
    state.screen = 'destination'
  }
  function changeMethod() {
    state.assistant = null
    state.role = 'origin'
    state.screen =
      state.purpose === 'verify' || state.purpose === 'unlink' ? 'verify' : state.purpose === 'bind' ? 'add' : 'login'
    state.notice = ''
    state.attempt = 'pending'
  }
  function restoreCaller() {
    state.lostCaller = false
    state.screen = state.linkExpired ? 'login' : 'consent'
    state.history = []
  }
  function simulate(status: AttemptStatus | 'lost-code' | 'lost-caller' | 'disabled') {
    if (status === 'lost-caller') {
      state.lostCaller = true
      if (state.screen === 'consent') state.screen = 'recover'
      return
    }
    if (status === 'disabled') {
      state.providerDisabled = true
      state.notice = '该登录方式已停用，请改用其他验证方式。'
      return
    }
    state.role = 'origin'
    if (status === 'lost-code') {
      state.lostCode = true
      state.screen = 'waiting'
      return
    }
    state.attempt = status
    state.assistant = status === 'paired' ? 'resume' : status === 'pending' ? 'pair' : 'result'
    state.screen = 'waiting'
    state.notice = ''
  }

  function selectReference(key: string, preserveScene = false) {
    const selected = referenceStates.find((item) => item.key === key)
    if (selected == null) return
    const savedScene = state.scene
    reset()
    state.scene = preserveScene ? savedScene : '07'
    state.reference = key
    const i = selected.index
    if (selected.group === 'F01') {
      if ([2, 11].includes(i)) {
        state.screen = 'password'
        state.showPassword = i === 11
      }
      if ([3, 4, 5, 6, 7, 12].includes(i)) {
        state.screen = 'waiting'
        state.provider = 'wechat'
        state.localAttempt = true
        state.attempt =
          i === 4 ? 'processing' : i === 5 ? 'cancelled' : i === 6 ? 'failed' : i === 7 ? 'expired' : 'pending'
      }
      if (i === 8) state.account = 'jia'
      if (i === 9) {
        state.account = 'jia'
        state.chooseOtherAccount = true
      }
      if (i === 10) state.product = 'XBuilder 产品模块'
    }
    if (selected.group === 'F02') {
      state.screen = (
        {
          1: 'switch',
          2: 'choose',
          3: 'create',
          4: 'verify',
          5: 'password',
          6: 'target',
          7: 'verify',
          8: 'link',
          9: 'verify',
          10: 'link',
          11: 'link',
          12: 'consent',
          13: 'verify',
          14: 'consent',
          15: 'consent',
          16: 'create',
          17: 'create',
          18: 'consent',
          19: 'password',
          20: 'consent',
          21: 'consent',
          22: 'verify',
          23: 'create',
          24: 'choose',
          25: 'create',
          26: 'link',
          27: 'password',
          28: 'create',
          29: 'create'
        } as Record<number, Screen>
      )[i]
      if ([1, 6, 7, 8, 10, 19, 20, 28].includes(i)) state.account = 'jia'
      if (i === 1 || i === 8) state.target = 'alex'
      state.fixedTarget = [7, 9, 10, 19].includes(i)
      if (state.screen === 'verify' || state.screen === 'password') state.purpose = 'verify'
      if (state.screen === 'consent') state.account = i === 18 ? 'rowan' : 'jia'
      state.existingGrant = i === 20
      state.extraScope = i === 14
      if (i === 13) state.notice = '上次验证已过期，请重新验证这个账号。'
      if (i === 9 || i === 22) state.notice = '未能验证目标账号，请使用该账号已有的登录方式重试。'
      if (i === 16) {
        state.customize = true
        state.username = '12'
        state.usernameError = '用户名需要以字母开头。'
      }
      if (i === 17) {
        state.customize = true
        state.displayName = ''
        state.displayNameError = '请输入显示名。'
      }
      if (i === 23) {
        state.pendingProvider = 'github'
        state.avatar = 'provider'
      }
    }
    if (['F03', 'F04', 'F05', 'F06', 'F07', 'F08'].includes(selected.group)) {
      state.purpose = 'verify'
      state.screen = selected.group === 'F03' ? 'launch' : selected.group === 'F08' ? 'result' : 'waiting'
      state.assistant = 'pair'
      if (selected.group === 'F03') {
        state.copied = i === 2
        if ([3, 7, 8].includes(i)) {
          state.provider = 'wechat'
          state.environment = i === 7 ? 'native' : 'mobile'
          state.operation = 'bind'
          state.purpose = 'bind'
          state.isOAuth = false
          state.account = 'jia'
        }
        if (i === 4) {
          state.environment = 'wechat'
          state.provider = 'google'
          state.purpose = 'login'
        }
        if (i === 5) state.purpose = 'login'
        if (i === 6) {
          state.environment = 'mobile'
          state.provider = 'wechat'
          state.purpose = 'unlink'
          state.operation = 'unlink'
          state.isOAuth = false
          state.account = 'jia'
        }
        if (i === 9) {
          state.fixedTarget = true
          state.account = 'jia'
        }
      }
      if (selected.group === 'F04') {
        state.lostCode = [1, 16].includes(i)
        state.attempt = [5, 11, 15].includes(i)
          ? 'expired'
          : i === 6
            ? 'processing'
            : i === 8
              ? 'failed'
              : i === 9
                ? 'cancelled'
                : [3, 13, 17].includes(i)
                  ? 'paired'
                  : 'pending'
        state.providerDisabled = [10, 11, 18].includes(i)
        if ([12, 14, 15, 16, 18].includes(i)) {
          state.provider = 'wechat'
          state.environment = 'mobile'
          state.operation = 'bind'
          state.purpose = 'bind'
          state.isOAuth = false
          state.account = 'jia'
        }
        if (i === 18) {
          state.screen = 'add'
          state.notice = '微信登录已停用，请选择其他第三方账号。'
        }
      }
      if (selected.group === 'F05') {
        state.role = 'assistant'
        if (i === 2) state.enteredCode = state.code
        if ([3, 4, 10, 11].includes(i)) state.codeError = i === 3 ? '请输入校验码。' : '校验码不符，请核对原页面。'
        if (i === 10) {
          state.attemptsRemaining = 1
          state.codeError = '校验码不符，仅剩 1 次尝试。'
        }
        if ([5, 11].includes(i)) {
          state.provider = 'wechat'
          state.environment = 'mobile'
          state.operation = 'bind'
          state.purpose = 'bind'
          state.isOAuth = false
        }
        if (i === 6) {
          state.provider = 'google'
          state.unsupported = true
        }
        if ([7, 9].includes(i)) state.purpose = 'login'
        if (i === 8) {
          state.purpose = 'unlink'
          state.operation = 'unlink'
          state.isOAuth = false
        }
      }
      if (selected.group === 'F06') {
        state.role = 'assistant'
        state.assistant = 'resume'
        state.attempt = 'paired'
        if (i === 2) {
          state.provider = 'wechat'
          state.environment = 'mobile'
          state.purpose = 'bind'
          state.operation = 'bind'
          state.isOAuth = false
        }
        if (i === 3) state.attempt = 'processing'
      }
      if (selected.group === 'F07') {
        state.role = 'assistant'
        state.assistant = 'result'
        state.attempt = [1, 6].includes(i)
          ? 'succeeded'
          : [2, 10].includes(i)
            ? 'cancelled'
            : [3, 8].includes(i)
              ? 'failed'
              : [4, 9].includes(i)
                ? 'processing'
                : 'expired'
        state.helperInvalid = i === 11
        if (i >= 6 && i <= 10) {
          state.provider = 'wechat'
          state.environment = 'mobile'
          state.purpose = 'bind'
          state.isOAuth = false
          state.operation = 'bind'
        }
      }
      if (selected.group === 'F08') {
        state.attempt = 'succeeded'
        if (i === 2) {
          state.provider = 'wechat'
          state.environment = 'mobile'
          state.operation = 'bind'
          state.purpose = 'bind'
          state.isOAuth = false
          state.account = 'jia'
          state.providerResult = 'unbound'
        }
        if ([3, 5].includes(i)) state.purpose = 'login'
        if ([4, 8].includes(i)) {
          state.provider = 'wechat'
          state.environment = 'mobile'
          state.operation = 'unlink'
          state.purpose = 'unlink'
          state.isOAuth = false
          state.account = 'jia'
          state.fixedTarget = true
        }
        state.providerDisabled = [7, 8].includes(i)
        if (i === 9) {
          state.fixedTarget = true
          state.account = 'jia'
        }
      }
    }
    if (selected.group === 'F09') {
      state.account = 'jia'
      state.lostCaller = true
      state.screen = (
        {
          1: 'result',
          2: 'link',
          3: 'recover',
          4: 'consent',
          5: 'recover',
          6: 'consent',
          7: 'login',
          8: 'create',
          9: 'recover',
          10: 'launch',
          11: 'recover',
          12: 'recover',
          13: 'verify',
          14: 'switch',
          15: 'verify'
        } as Record<number, Screen>
      )[i]
      state.purpose = 'verify'
      state.lostCaller = ![4, 6].includes(i)
      state.linkExpired = i === 5
      if ([3, 5].includes(i)) state.committed = '微信账号已绑定。'
      if (i === 11) state.committed = '新账号已创建。'
      if (i === 14) state.target = 'alex'
      if (i === 1) state.attempt = 'succeeded'
    }
    if (selected.group === 'F10') {
      state.screen = 'terminal'
      state.canReturn = [2, 6, 7].includes(i)
      if (i === 1) {
        state.terminalTitle = '无法确认请求来源'
        state.terminalDescription = '请从原应用重新发起登录。'
      }
      if (i === 3) {
        state.terminalTitle = '无法继续本次登录'
        state.terminalDescription = '无法恢复原来的登录请求。请自行回到 XAtom，重新发起登录。'
      }
      if ([4, 8].includes(i)) {
        state.terminalTitle = '已取消本次操作'
        state.terminalDescription = '你可以回到原应用重新发起登录。'
      }
      if ([6, 8, 9].includes(i)) {
        state.environment = 'mobile'
        state.isOAuth = false
      }
      if (i === 7) state.environment = 'native'
    }
    if (selected.group === 'F11') {
      state.environment = i === 4 ? 'mini' : 'half'
      state.screen = (
        {
          1: 'login',
          2: 'consent',
          3: 'password',
          4: 'login',
          5: 'choose',
          6: 'launch',
          7: 'create',
          8: 'verify',
          9: 'result'
        } as Record<number, Screen>
      )[i]
      if (i === 2) state.account = 'jia'
      if ([8, 9].includes(i)) state.purpose = 'verify'
      if (i === 9) state.attempt = 'succeeded'
    }
    if (selected.group === 'F12') {
      state.screen = 'settings'
      state.account = i === 1 ? 'jia' : null
    }
    if (selected.group === 'F13') {
      state.environment = i === 1 ? 'desktop' : [9, 10].includes(i) ? 'native' : 'mobile'
      state.screen = (
        {
          1: 'login',
          2: 'login',
          3: 'methods',
          4: 'add',
          5: 'verify',
          6: 'link',
          7: 'unlink',
          8: 'login',
          9: 'login',
          10: 'consent',
          11: 'password',
          12: 'verify',
          13: 'methods',
          14: 'methods',
          15: 'verify',
          16: 'methods',
          17: 'add',
          18: 'waiting',
          19: 'unlink',
          20: 'login',
          21: 'verify',
          22: 'link'
        } as Record<number, Screen>
      )[i]
      if (![1, 2, 8, 9, 11, 18, 20].includes(i)) state.account = 'jia'
      if ([3, 4, 5, 6, 7, 12, 13, 14, 15, 16, 17, 19, 21, 22].includes(i)) {
        state.isOAuth = false
        state.operation = [7, 15, 19].includes(i) ? 'unlink' : 'bind'
        state.fixedTarget = true
        state.purpose = state.operation === 'unlink' ? 'unlink' : 'verify'
      }
      if ([15, 21, 22].includes(i)) state.notice = '上次验证已过期，请重新验证当前账号。'
      if (i === 16) state.notice = '这个第三方账号已绑定到当前账号。'
      if (i === 17) state.notice = '这个第三方账号已绑定，请选择其他第三方账号。'
      if (i === 14) state.methods = state.methods.filter((method) => method.provider !== 'github')
    }
    state.history =
      state.screen === 'login' || state.screen === 'methods' || state.screen === 'settings'
        ? []
        : [state.isOAuth ? 'login' : 'methods']
  }
  function selectScene(id: string) {
    const selected = scenes.find((item) => item.id === id)
    if (selected == null) return
    selectReference(selected.initial)
    state.scene = id
    if (id === '03' || id === '10') state.environment = 'wechat'
    if (id === '02') state.methods = state.methods.filter((method) => method.provider !== 'wechat')
    if (id === '17') state.product = 'XBuilder 产品模块'
    if (id === '18') state.product = 'XAtom 内嵌网页'
  }

  return {
    state,
    isMini,
    isDesktop,
    provider,
    pendingProvider,
    scene,
    reference,
    environmentName,
    account,
    target,
    originName,
    helperName,
    purposeText,
    cancelText,
    title,
    navigate,
    back,
    reset,
    chooseEnvironment,
    startProvider,
    finishProvider,
    cancelProvider,
    showAssistant,
    pair,
    resumeAssistant,
    cancelAssistant,
    checkResult,
    useResult,
    retry,
    copyLink,
    copyCode,
    bindExisting,
    confirmLink,
    createAccount,
    openPassword,
    submitPassword,
    addMethod,
    removeMethod,
    confirmUnlink,
    finish,
    cancel,
    changeMethod,
    restoreCaller,
    simulate,
    selectReference,
    selectScene,
    continueAccount
  }
}
export type PrototypeModel = ReturnType<typeof usePrototype>
