import type { Scene } from './account-preview'

type ReviewState = { code: string; zh: string; en: string; scene: Scene }
type ReviewGroup = { code: string; zh: string; en: string; states: ReviewState[] }

// #3350 uses Hxx-yy for reference frames.
export const reviewGroups: ReviewGroup[] = [
  {
    code: 'H01',
    zh: '登录',
    en: 'Sign in',
    states: [
      { code: 'H01-01', zh: '从 {app} 登录', en: 'Sign in from {app}', scene: 'login' },
      { code: 'H01-02', zh: '直接访问账号页', en: 'Direct sign-in', scene: 'local' },
      { code: 'H01-03', zh: '已有登录会话', en: 'Existing session', scene: 'current' },
      { code: 'H01-04', zh: '浏览器限制', en: 'Browser restrictions', scene: 'H01-04' },
      { code: 'H01-05', zh: '无法登录', en: 'No sign-in methods', scene: 'H01-05' },
      { code: 'H01-06', zh: '密码登录', en: 'Password sign-in', scene: 'password' },
      { code: 'H01-07', zh: '密码验证失败', en: 'Incorrect credentials', scene: 'badPassword' },
      { code: 'H01-08', zh: '单次验证已取消', en: 'Verification canceled', scene: 'H01-08' },
      { code: 'H01-09', zh: '请求过于频繁', en: 'Too many requests', scene: 'H01-09' },
      { code: 'H01-10', zh: '切换密码登录账号', en: 'Switch via password', scene: 'H01-10' },
      { code: 'H01-11', zh: '改用其他账号', en: 'Use another account', scene: 'H01-11' },
      { code: 'H01-12', zh: '显示密码', en: 'Show password', scene: 'H01-12' },
      { code: 'H01-13', zh: '已填写', en: 'Form filled', scene: 'H01-13' },
      { code: 'H01-14', zh: '已退出', en: 'Signed out', scene: 'H01-14' },
      { code: 'H01-15', zh: '第三方验证失败', en: 'Provider failed', scene: 'H01-15' },
      { code: 'H01-16', zh: '登录进度变化（已登录）', en: 'Progress changed (signed in)', scene: 'H01-16' },
      { code: 'Demo', zh: '登录进度变化（未登录）', en: 'Progress changed (signed out)', scene: 'H01-16-guest' }
    ]
  },
  {
    code: 'H02',
    zh: '等待验证',
    en: 'Waiting for verification',
    states: [
      { code: 'H02-01', zh: '等待第三方验证', en: 'Waiting for provider', scene: 'H02-01' },
      { code: 'H02-02', zh: '验证中改选方式', en: 'Change method', scene: 'H02-02' },
      { code: 'H02-03', zh: '重新验证另一个账号', en: 'Verify another account', scene: 'H02-03' },
      { code: 'H02-04', zh: '验证结果待处理', en: 'Result pending', scene: 'H02-04' },
      { code: 'H02-05', zh: '第三方验证超时', en: 'Verification timed out', scene: 'H02-05' },
      { code: 'H02-06', zh: '已收到结果后超时', en: 'Timed out after result', scene: 'H02-06' },
      { code: 'H02-07', zh: '更多操作', en: 'More options', scene: 'H02-07' },
      { code: 'H02-08', zh: '刷新状态', en: 'Refresh status', scene: 'H02-08' },
      { code: 'H02-09', zh: '等待微信验证', en: 'Waiting for WeChat', scene: 'wait' },
      { code: 'H02-10', zh: '绑定前等待第三方验证', en: 'Waiting before linking', scene: 'H02-10' },
      { code: 'H02-11', zh: '解绑前等待验证', en: 'Waiting before unlinking', scene: 'H02-11' },
      { code: 'H02-12', zh: '解绑前验证超时', en: 'Unlink timeout', scene: 'H02-12' },
      { code: 'H02-13', zh: '更多操作·验证已有账号', en: 'More verification options', scene: 'H02-13' }
    ]
  },
  {
    code: 'H03',
    zh: '确认登录',
    en: 'Confirm sign-in',
    states: [
      { code: 'H03-01', zh: '两个账号不一致', en: 'Different accounts', scene: 'switch' },
      { code: 'H03-02', zh: '切换到其他账号', en: 'Switch to another account', scene: 'H03-02' },
      { code: 'H03-03', zh: '未登录时确认账号', en: 'Confirm without a session', scene: 'H03-03' },
      { code: 'H03-04', zh: '确认同一账号', en: 'Confirm the same account', scene: 'H03-04' }
    ]
  },
  {
    code: 'H04',
    zh: '创建或绑定账号',
    en: 'Create or link',
    states: [{ code: 'H04-01', zh: '首次使用第三方账号', en: 'First sign-in with provider', scene: 'choose' }]
  },
  {
    code: 'H05',
    zh: '创建新账号',
    en: 'Create account',
    states: [
      { code: 'H05-01', zh: '确认初始资料', en: 'Initial profile', scene: 'create' },
      { code: 'H05-02', zh: '缺少第三方资料', en: 'Missing provider profile', scene: 'noAvatar' },
      { code: 'H05-03', zh: '仅有第三方头像', en: 'Provider picture only', scene: 'avatarOnly' },
      { code: 'H05-04', zh: '创建时切换账号', en: 'Switch when creating', scene: 'createSwitch' },
      { code: 'H05-05', zh: '用户名已被占用', en: 'Username taken', scene: 'taken' },
      { code: 'H05-06', zh: '头像预览失败', en: 'Picture preview failed', scene: 'avatarFailed' },
      { code: 'H05-07', zh: '提交时用户名被占用', en: 'Username taken on submit', scene: 'H05-07' },
      { code: 'H05-08', zh: '保存头像失败', en: 'Picture save failed', scene: 'H05-08' },
      { code: 'H05-09', zh: '提交时头像不可用', en: 'Picture unavailable on submit', scene: 'H05-09' },
      { code: 'H05-10', zh: '用户名格式不符', en: 'Invalid username', scene: 'H05-10' },
      { code: 'H05-11', zh: '显示名为空', en: 'Empty display name', scene: 'H05-11' },
      { code: 'H05-12', zh: '使用默认头像', en: 'Default picture', scene: 'H05-12' },
      { code: 'H05-13', zh: '长显示名', en: 'Long display name', scene: 'H05-13' },
      { code: 'H05-14', zh: '更多操作', en: 'More options', scene: 'H05-14' },
      { code: 'H05-15', zh: '用户名可用', en: 'Username available', scene: 'H05-15' },
      { code: 'H05-16', zh: '资料编辑时进度变化', en: 'Progress changed while editing', scene: 'H05-16' },
      { code: 'H05-17', zh: '编辑建议用户名', en: 'Edit suggested username', scene: 'H05-17' },
      { code: 'H05-18', zh: '用户名为空', en: 'Empty username', scene: 'H05-18' },
      { code: 'H05-19', zh: '显示名过长', en: 'Display name too long', scene: 'H05-19' }
    ]
  },
  {
    code: 'H06',
    zh: '选择绑定目标',
    en: 'Choose a target',
    states: [
      { code: 'H06-01', zh: '选择要绑定的账号', en: 'Choose account to link', scene: 'targetChoice' },
      { code: 'H06-02', zh: '更多操作', en: 'More options', scene: 'H06-02' }
    ]
  },
  {
    code: 'H07',
    zh: '验证账号',
    en: 'Verify account',
    states: [
      { code: 'H07-01', zh: '验证已有账号', en: 'Verify existing account', scene: 'verify' },
      { code: 'H07-02', zh: '验证当前账号', en: 'Verify current account', scene: 'verifyCurrent' },
      { code: 'H07-03', zh: '绑定前验证', en: 'Verify before linking', scene: 'verifyAdd' },
      { code: 'H07-04', zh: '解绑前验证', en: 'Verify before unlinking', scene: 'verifyRemove' },
      { code: 'H07-05', zh: '用密码验证已有账号', en: 'Verify existing account by password', scene: 'proof' },
      { code: 'H07-06', zh: '固定账号的密码验证', en: 'Fixed account password', scene: 'known' },
      { code: 'H07-07', zh: '验证未通过', en: 'Verification failed', scene: 'H07-07' },
      { code: 'H07-08', zh: '目标账号无法验证', en: 'Cannot verify account', scene: 'H07-08' },
      { code: 'H07-09', zh: '单次验证失败', en: 'Single attempt failed', scene: 'H07-09' },
      { code: 'H07-10', zh: '使用密码验证', en: 'Use password', scene: 'H07-10' },
      { code: 'H07-11', zh: '重新验证', en: 'Verify again', scene: 'H07-11' },
      { code: 'H07-12', zh: '其他页面已改选绑定', en: 'Link choice changed elsewhere', scene: 'H07-12' },
      { code: 'H07-13', zh: '解绑前重新验证', en: 'Verify again to unlink', scene: 'H07-13' },
      { code: 'H07-14', zh: '更多操作', en: 'More options', scene: 'H07-14' },
      { code: 'H07-15', zh: '仅填写密码', en: 'Password only', scene: 'H07-15' },
      { code: 'H07-16', zh: '密码验证失败', en: 'Wrong password', scene: 'badProof' },
      { code: 'H07-17', zh: '固定账号密码错误', en: 'Wrong password for fixed account', scene: 'badKnown' },
      { code: 'H07-18', zh: '验证账号不符', en: 'Account mismatch', scene: 'H07-18' },
      { code: 'H07-19', zh: '提交时证明失效', en: 'Proof expired on submit', scene: 'H07-19' },
      { code: 'H07-20', zh: '解绑前验证失败', en: 'Verification failed before unlinking', scene: 'H07-20' },
      { code: 'H07-21', zh: '更多操作·密码验证', en: 'More password options', scene: 'H07-21' }
    ]
  },
  {
    code: 'H08',
    zh: '确认绑定',
    en: 'Confirm linking',
    states: [
      { code: 'H08-01', zh: '确认绑定', en: 'Confirm link', scene: 'link' },
      { code: 'H08-02', zh: '确认绑定到当前账号', en: 'Link to current account', scene: 'linkCurrent' },
      { code: 'H08-03', zh: '绑定并切换账号', en: 'Link and switch', scene: 'linkSwitch' },
      { code: 'H08-04', zh: '验证已过期', en: 'Verification expired', scene: 'proofExpired' },
      { code: 'H08-05', zh: '更多操作·绑定并登录', en: 'More sign-in options', scene: 'H08-05' },
      { code: 'H08-06', zh: '更多操作·账号管理', en: 'More management options', scene: 'H08-06' },
      { code: 'H08-07', zh: '绑定到所选账号', en: 'Link to selected account', scene: 'H08-07' },
      { code: 'H08-08', zh: '验证过期', en: 'Expired verification', scene: 'H08-08' },
      { code: 'Demo', zh: '继续未完成的绑定', en: 'Resume linking', scene: 'resume' }
    ]
  },
  {
    code: 'H09',
    zh: '已绑定的账号',
    en: 'Linked accounts',
    states: [
      { code: 'H09-01', zh: '已绑定的账号', en: 'Linked accounts', scene: 'manage' },
      { code: 'H09-02', zh: '只有密码', en: 'Password only', scene: 'empty' },
      { code: 'H09-03', zh: '仅剩一个账号可用于登录', en: 'Last available method', scene: 'lastMethod' },
      { code: 'H09-04', zh: '提供方已停用', en: 'Provider disabled', scene: 'disabled' },
      { code: 'H09-05', zh: '同一平台的多个账号', en: 'Multiple identities', scene: 'multi' },
      { code: 'H09-06', zh: '已绑定到当前账号', en: 'Already linked here', scene: 'already' },
      { code: 'H09-07', zh: '列表加载失败', en: 'List failed to load', scene: 'H09-07' },
      { code: 'H09-08', zh: '下一页', en: 'Next page', scene: 'H09-08' },
      { code: 'H09-09', zh: '翻页时切换账号', en: 'Account changed during paging', scene: 'H09-09' },
      { code: 'H09-10', zh: '并发解绑冲突', en: 'Unlink conflict', scene: 'H09-10' },
      { code: 'H09-11', zh: '已绑定', en: 'Linked', scene: 'linked' },
      { code: 'H09-12', zh: '已解绑', en: 'Unlinked', scene: 'unlinked' },
      { code: 'H09-13', zh: '绑定时交互已过期', en: 'Expired while linking', scene: 'H09-13' },
      { code: 'Demo', zh: '长用户名与昵称', en: 'Long names', scene: 'long' }
    ]
  },
  {
    code: 'H10',
    zh: '绑定第三方账号',
    en: 'Link an account',
    states: [
      { code: 'H10-01', zh: '绑定第三方账号', en: 'Link third-party account', scene: 'add' },
      { code: 'H10-02', zh: '已绑定到其他账号', en: 'Linked elsewhere', scene: 'occupied' },
      { code: 'H10-03', zh: '第三方验证未完成', en: 'Verification incomplete', scene: 'interrupted' },
      { code: 'H10-04', zh: '第三方验证失败', en: 'Provider verification failed', scene: 'H10-04' }
    ]
  },
  {
    code: 'H11',
    zh: '确认解绑',
    en: 'Confirm unlinking',
    states: [
      { code: 'H11-01', zh: '确认解绑', en: 'Confirm unlinking', scene: 'remove' },
      { code: 'H11-02', zh: '提供方停用后解绑', en: 'Unlink disabled provider', scene: 'removeDisabled' },
      { code: 'H11-03', zh: '跨页核对已绑定的账号', en: 'Review across pages', scene: 'H11-03' },
      { code: 'H11-04', zh: '解绑时证明已过期', en: 'Proof expired', scene: 'H11-04' },
      { code: 'H11-05', zh: '保留项变化后再次确认', en: 'Review changed methods', scene: 'H11-05' },
      { code: 'H11-06', zh: '更多操作', en: 'More options', scene: 'H11-06' }
    ]
  },
  {
    code: 'H12',
    zh: '确认账号',
    en: 'Confirm account',
    states: [
      { code: 'H12-01', zh: '已有授权', en: 'Already authorized', scene: 'covered' },
      { code: 'H12-02', zh: '切换后确认', en: 'Confirm after switch', scene: 'H12-02' }
    ]
  },
  {
    code: 'H13',
    zh: '确认授权',
    en: 'Consent',
    states: [
      { code: 'H13-01', zh: '首次授权', en: 'First authorization', scene: 'consent' },
      { code: 'H13-02', zh: '请求新增权限', en: 'Additional permissions', scene: 'expanded' },
      { code: 'H13-03', zh: '绑定后确认授权', en: 'Confirm after linking', scene: 'H13-03' },
      { code: 'H13-04', zh: '绑定后授权', en: 'Authorize after linking', scene: 'H13-04' },
      { code: 'H13-05', zh: '创建后授权', en: 'Authorize after creation', scene: 'H13-05' },
      { code: 'H13-06', zh: '切换账号后授权', en: 'Authorize after switch', scene: 'H13-06' }
    ]
  },
  {
    code: 'H14',
    zh: '结果与恢复',
    en: 'Results and recovery',
    states: [
      { code: 'H14-01', zh: '交互已过期', en: 'Interaction expired', scene: 'expired' },
      { code: 'H14-02', zh: '会话发生变化', en: 'Session changed', scene: 'invalid' },
      { code: 'H14-03', zh: '服务暂时不可用', en: 'Service unavailable', scene: 'H14-03' },
      { code: 'H14-04', zh: '无法完成请求', en: 'Request failed', scene: 'H14-04' },
      { code: 'H14-05', zh: '入口参数无效', en: 'Invalid parameters', scene: 'H14-05' },
      { code: 'H14-06', zh: '无法安全返回', en: 'Unsafe return', scene: 'H14-06' },
      { code: 'H14-07', zh: '网络中断', en: 'Offline', scene: 'offline' },
      { code: 'H14-08', zh: '本地登录已取消', en: 'Local sign-in canceled', scene: 'H14-08' },
      { code: 'H14-09', zh: '账号已创建但会话丢失', en: 'Session lost after creation', scene: 'H14-09' },
      { code: 'H14-10', zh: '请求已结束', en: 'Request ended', scene: 'H14-10' },
      { code: 'H14-11', zh: '恢复最新进度', en: 'Resume progress', scene: 'H14-11' },
      { code: 'H14-12', zh: '结果保留期已过', en: 'Result expired', scene: 'H14-12' },
      { code: 'H14-13', zh: '本地交互过期', en: 'Local interaction expired', scene: 'H14-13' },
      { code: 'H14-14', zh: '读取时会话不匹配', en: 'Session mismatch', scene: 'H14-14' },
      { code: 'H14-15', zh: '登录交互已失效', en: 'Invalid sign-in', scene: 'H14-15' },
      { code: 'H14-16', zh: '本地请求失败', en: 'Local request failed', scene: 'H14-16' },
      { code: 'H14-17', zh: '本地服务暂不可用', en: 'Local service unavailable', scene: 'H14-17' },
      { code: 'Demo', zh: '已拒绝访问', en: 'Access declined', scene: 'denied' },
      { code: 'Demo', zh: '已取消登录', en: 'Sign-in canceled', scene: 'cancelled' }
    ]
  }
]
