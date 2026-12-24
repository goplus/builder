import { exampleAccounts, identity } from './account-fixtures'

export const scenes = {
  login: ['登录 XBuilder', 'Sign in to XBuilder'],
  password: ['使用密码登录', 'Sign in with a password'],
  current: ['继续登录 XBuilder', 'Continue to XBuilder'],
  switch: ['选择 XBuilder 账号', 'Choose an XBuilder account'],
  choose: ['以前在这里做过作品吗？', 'Have you made projects here before?'],
  create: ['创建 XBuilder 账号', 'Create an XBuilder account'],
  verify: ['你以前是怎么登录的？', 'How did you sign in before?'],
  proof: ['使用密码验证', 'Verify with a password'],
  link: ['确认添加登录方式', 'Link this sign-in method?'],
  manage: ['登录方式', 'Sign-in methods'],
  add: ['添加登录方式', 'Add a sign-in method'],
  remove: ['移除登录方式？', 'Remove this sign-in method?'],
  consent: ['确认授权', 'Review permissions'],
  wait: ['等待验证', 'Waiting for verification'],
  expired: ['登录请求已过期', 'Sign-in request expired'],
  offline: ['网络连接中断', 'Connection lost'],
  done: ['登录成功', 'Signed in'],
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
  long: ['长用户名与昵称', 'Long names'],
  other: ['其他登录方式', 'Other sign-in options']
}

export type Scene = keyof typeof scenes
export const sceneKeys = Object.keys(scenes) as Scene[]
const presets = {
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
  long: 'manage',
  other: 'login'
} as const
export type Step = Exclude<Scene, keyof typeof presets>

export function firstStep(scene: Scene): Step {
  return Object.hasOwn(presets, scene) ? presets[scene as keyof typeof presets] : (scene as Step)
}

export function initialState(scene: Scene) {
  const { wechat, github, google, main, alex } = exampleAccounts()
  if (['covered', 'expanded', 'done', 'link'].includes(scene)) main.grant = 'read'
  const step = firstStep(scene)
  if (step === 'remove' || ['already', 'multi', 'long'].includes(scene)) main.methods.push(github)
  if (scene === 'multi') main.methods.push(identity('GitHub', 'gh2', 'jia-dev', '2026-08-18'))
  if (scene === 'disabled') main.methods = [wechat, { ...github, enabled: false }]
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
  const adding = step === 'add' || scene === 'known'
  const signedIn =
    adding || scene === 'link' || ['current', 'switch', 'manage', 'remove', 'consent', 'done', 'denied'].includes(step)
  return {
    scene,
    step,
    accounts: [main, alex],
    active: signedIn ? 0 : -1,
    target: signedIn || step === 'link' || step === 'proofExpired' ? 0 : -1,
    candidate: 1,
    pending: scene === 'occupied' || step === 'switch' ? google : github,
    selectedId: github.id,
    purpose: (adding ? 'add' : step === 'remove' ? 'remove' : 'login') as 'add' | 'remove' | 'login',
    notice: (scene === 'already' ? 'already' : null) as 'already' | 'same' | 'linked' | 'created' | 'removed' | null,
    issue: (scene === 'occupied' || scene === 'interrupted' ? scene : null) as
      | 'occupied'
      | 'interrupted'
      | 'password'
      | 'verification'
      | null,
    lastMethod: '',
    signInMethod: '',
    recovered: scene === 'link',
    verifiedWith: step === 'link' ? '微信' : '',
    more: scene === 'other' || scene === 'password',
    otherMethods: false
  }
}
