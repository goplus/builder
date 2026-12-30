import { exampleAccounts, identity, wechatIdentities } from './account-fixtures'

export const scenes = {
  login: ['登录 {app}', 'Sign in to {app}'],
  password: ['使用密码登录', 'Other sign-in options'],
  current: ['继续登录 {app}', 'Continue to {app}'],
  switch: ['要用这个账号登录吗？', 'Sign in with this account?'],
  choose: ['你有 XBuilder 账号吗？', 'Do you have an XBuilder Account?'],
  create: ['创建账号', 'Create an account'],
  targetChoice: ['要绑定这个{provider}账号吗？', 'Link this {provider} account?'],
  verify: ['验证你的账号', 'Verify your account'],
  proof: ['使用密码验证', 'Verify with a password'],
  link: ['确认绑定第三方账号', 'Link this third-party account?'],
  manage: ['管理登录方式', 'Manage sign-in methods'],
  add: ['绑定第三方账号', 'Link a third-party account'],
  remove: ['解绑这个第三方账号吗？', 'Unlink this third-party account?'],
  consent: ['确认授权', 'Review permissions'],
  wait: ['等待验证', 'Waiting for verification'],
  expired: ['登录请求已过期', 'Sign-in request expired'],
  offline: ['网络连接中断', 'Connection lost'],
  denied: ['已拒绝访问', 'Access declined'],
  cancelled: ['已取消登录', 'Sign-in canceled'],
  covered: ['已有授权', 'Already authorized'],
  expanded: ['申请新增权限', 'Additional permissions'],
  multi: ['同一平台的多个账号', 'Multiple identities'],
  disabled: ['平台已停用', 'Disabled provider'],
  empty: ['仅有密码', 'Password only'],
  already: ['已绑定当前账号', 'Already linked'],
  occupied: ['已绑定其他账号', 'Linked elsewhere'],
  known: ['验证当前账号的密码', 'Verify a known account'],
  proofExpired: ['验证已过期', 'Verification expired'],
  resume: ['继续未完成的绑定', 'Resume linking'],
  noAvatar: ['无第三方资料', 'Missing profile'],
  local: ['直接登录账号中心', 'Direct sign-in'],
  interrupted: ['第三方验证已取消', 'Provider canceled'],
  invalid: ['登录状态已变更', 'Session changed'],
  long: ['长用户名与昵称', 'Long names']
}

export type Scene = keyof typeof scenes | keyof typeof presets
const presets = {
  proofExpired: 'link',
  'H01-04': 'login',
  'H01-05': 'login',
  'H01-08': 'login',
  'H01-09': 'password',
  'H01-10': 'password',
  'H01-11': 'login',
  'H01-12': 'password',
  'H01-13': 'password',
  'H01-14': 'login',
  'H01-15': 'login',
  'H01-16': 'current',
  'H01-16-guest': 'login',
  'H02-01': 'wait',
  'H02-02': 'wait',
  'H02-03': 'wait',
  'H02-04': 'wait',
  'H02-05': 'wait',
  'H02-06': 'wait',
  'H02-07': 'wait',
  'H02-08': 'wait',
  'H02-10': 'wait',
  'H02-11': 'wait',
  'H02-12': 'wait',
  'H02-13': 'wait',
  'H03-02': 'switch',
  'H03-03': 'switch',
  'H03-04': 'switch',
  'H05-07': 'create',
  'H05-08': 'create',
  'H05-09': 'create',
  'H05-10': 'create',
  'H05-11': 'create',
  'H05-12': 'create',
  'H05-13': 'create',
  'H05-14': 'create',
  'H05-15': 'create',
  'H05-16': 'create',
  'H05-17': 'create',
  'H05-18': 'create',
  'H05-19': 'create',
  'H06-02': 'targetChoice',
  'H07-07': 'verify',
  'H07-08': 'verify',
  'H07-09': 'verify',
  'H07-10': 'proof',
  'H07-11': 'verify',
  'H07-12': 'verify',
  'H07-13': 'verify',
  'H07-14': 'verify',
  'H07-15': 'proof',
  'H07-18': 'verify',
  'H07-19': 'verify',
  'H07-20': 'verify',
  'H07-21': 'proof',
  'H08-05': 'link',
  'H08-06': 'link',
  'H08-07': 'link',
  'H08-08': 'link',
  'H09-07': 'manage',
  'H09-08': 'manage',
  'H09-09': 'manage',
  'H09-10': 'manage',
  'H09-13': 'manage',
  'H10-04': 'add',
  'H11-03': 'remove',
  'H11-04': 'remove',
  'H11-05': 'remove',
  'H11-06': 'remove',
  'H12-02': 'consent',
  'H13-03': 'consent',
  'H13-04': 'consent',
  'H13-05': 'consent',
  'H13-06': 'consent',
  'H14-03': 'invalid',
  'H14-04': 'invalid',
  'H14-05': 'invalid',
  'H14-06': 'invalid',
  'H14-08': 'invalid',
  'H14-09': 'invalid',
  'H14-10': 'invalid',
  'H14-11': 'invalid',
  'H14-12': 'invalid',
  'H14-13': 'invalid',
  'H14-14': 'invalid',
  'H14-15': 'invalid',
  'H14-16': 'invalid',
  'H14-17': 'invalid',
  badPassword: 'password',
  avatarOnly: 'create',
  createSwitch: 'create',
  taken: 'create',
  avatarFailed: 'create',
  verifyCurrent: 'verify',
  verifyAdd: 'verify',
  verifyRemove: 'verify',
  badProof: 'proof',
  badKnown: 'proof',
  linkCurrent: 'link',
  linkSwitch: 'link',
  lastMethod: 'manage',
  linked: 'manage',
  unlinked: 'manage',
  removeDisabled: 'remove',

  covered: 'consent',
  expanded: 'consent',
  multi: 'manage',
  disabled: 'manage',
  empty: 'manage',
  already: 'manage',
  occupied: 'add',
  known: 'proof',
  resume: 'link',
  noAvatar: 'create',
  local: 'login',
  interrupted: 'add',
  long: 'manage'
} as const
export const sceneKeys = [...new Set([...Object.keys(scenes), ...Object.keys(presets)])] as Scene[]
export type Step = Exclude<Scene, keyof typeof presets>

export function firstStep(scene: Scene): Step {
  return Object.hasOwn(presets, scene) ? presets[scene as keyof typeof presets] : (scene as Step)
}

export function initialState(scene: Scene) {
  const { wechat, github, google, main, alex } = exampleAccounts()
  if (['covered', 'expanded', 'link'].includes(scene)) main.grant = 'read'
  const step = firstStep(scene)
  if (step === 'login' || step === 'consent' || step === 'current') main.methods.push(wechatIdentities[1])
  const removing = step === 'remove' || ['verifyRemove', 'H02-11', 'H02-12', 'H07-13', 'H07-20'].includes(scene)
  if (removing || ['linked', 'already', 'multi', 'long', 'H09-08', 'H13-03'].includes(scene)) main.methods.push(github)
  const apple = identity('Apple', 'Apple', 'Jia', '2026-08-20')
  if (['multi', 'H09-08', 'H11-03'].includes(scene)) {
    main.methods.push(identity('GitHub', 'gh2', 'jia-dev', '2026-08-18'), wechatIdentities[1], apple)
  }
  if (scene === 'H11-05') main.methods.push(wechatIdentities[1])
  if (scene === 'H09-10') main.methods = [wechat]
  const switched = ['H09-09', 'H12-02', 'H13-04', 'H13-06'].includes(scene)
  if (scene === 'H03-02' || scene === 'H12-02') alex.grant = 'read'
  if (scene === 'H13-04') alex.methods.push(github)
  if (scene === 'H13-05')
    Object.assign(main, {
      id: '10003',
      username: 'rowan',
      displayName: 'Rowan',
      avatar: github.avatar,
      methods: [github]
    })
  if (scene === 'disabled') main.methods = [wechat, { ...github, enabled: false }]
  if (scene === 'removeDisabled') github.enabled = false
  if (scene === 'lastMethod') main.methods = [wechat]
  if (scene === 'avatarOnly' || scene === 'H05-17') github.nickname = null
  if (scene === 'empty') main.methods = []
  if (scene === 'long') {
    main.displayName = 'Jia'.repeat(32)
    main.username = 'long_username_'.repeat(7)
    github.nickname = 'ROWAN'.repeat(20)
  }
  if (scene === 'noAvatar') {
    github.avatar = null
    github.nickname = null
  }
  const adding =
    step === 'add' ||
    ['known', 'badKnown', 'verifyAdd', 'linkCurrent', 'H02-10', 'H07-08', 'H07-09', 'H08-06', 'H08-08'].includes(scene)
  const signedIn =
    adding ||
    removing ||
    [
      'H01-10',
      'H01-11',
      'H02-03',
      'H02-06',
      'H02-13',
      'H07-11',
      'H07-12',
      'H07-15',
      'H07-18',
      'H07-19',
      'H08-05',
      'H08-07',
      'createSwitch',
      'verifyCurrent',
      'linkSwitch',
      'link',
      'resume'
    ].includes(scene) ||
    ['targetChoice', 'current', 'switch', 'manage', 'remove', 'consent', 'denied'].includes(step)
  return {
    scene,
    step,
    accounts: [main, alex],
    retryAfter: scene === 'H01-09' ? Date.now() + 10000 : null,
    active: scene === 'H03-03' ? -1 : switched || scene === 'H03-04' ? 1 : signedIn ? 0 : -1,
    target:
      step === 'targetChoice'
        ? -1
        : ['linkSwitch', 'H02-03', 'H02-06', 'H02-13'].includes(scene)
          ? 1
          : signedIn || step === 'link' || scene === 'H02-02'
            ? 0
            : -1,
    candidate: 1,
    pending: scene === 'H11-03' ? apple : scene === 'occupied' || step === 'switch' ? google : github,
    selectedId: scene === 'H11-03' ? apple.id : github.id,
    purpose: (adding ? 'add' : removing ? 'remove' : 'login') as 'add' | 'remove' | 'login',
    notice: (scene === 'H13-05'
      ? 'created'
      : ['linked', 'H13-03', 'H13-04'].includes(scene)
        ? 'linked'
        : scene === 'unlinked'
          ? 'removed'
          : scene === 'already'
            ? 'already'
            : null) as 'already' | 'linked' | 'created' | 'removed' | null,
    issue: (['H01-15', 'H07-07', 'H07-09', 'H07-20', 'H10-04'].includes(scene)
      ? 'verification'
      : ['badPassword', 'badProof', 'badKnown'].includes(scene)
        ? 'password'
        : scene === 'occupied' || scene === 'interrupted'
          ? scene
          : null) as 'occupied' | 'interrupted' | 'password' | 'verification' | 'unlinkedIdentity' | null,
    lastMethod: '',
    signInMethod: step === 'consent' ? 'wechat' : '',
    pickingProvider: '',
    returnedToApp: false,
    appSignedIn: false,
    recheckingRemoval: false,
    verifiedWith: step === 'link' ? '微信' : ''
  }
}
