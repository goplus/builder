import wechatLogo from '@/components/account/sign-in/provider-button/wechat-colorful.svg'
import qqLogo from '@/components/account/sign-in/provider-button/qq-colorful.svg'
import githubLogo from '@/components/account/sign-in/provider-button/github-colorful.svg'
import googleLogo from '@/components/account/sign-in/provider-button/google-colorful.svg'
import appleLogo from '@/components/account/sign-in/provider-button/apple-colorful.svg'
import xLogo from '@/components/account/sign-in/provider-button/x-colorful.svg'

export type ProviderName = 'wechat' | 'qq' | 'github' | 'google' | 'apple' | 'x'
export type Environment = 'mini' | 'half' | 'mobile' | 'wechat' | 'desktop' | 'native'
export type Screen =
  | 'login'
  | 'password'
  | 'choose'
  | 'create'
  | 'verify'
  | 'target'
  | 'switch'
  | 'link'
  | 'consent'
  | 'methods'
  | 'add'
  | 'unlink'
  | 'launch'
  | 'waiting'
  | 'result'
  | 'recover'
  | 'terminal'
  | 'settings'
  | 'destination'
export type Purpose = 'login' | 'verify' | 'bind' | 'unlink'
export type AttemptStatus = 'pending' | 'paired' | 'processing' | 'succeeded' | 'cancelled' | 'failed' | 'expired'
export type ProviderResult = 'bound' | 'unbound' | 'other'

export const providers: { name: ProviderName; label: string; logo: string; identity: string }[] = [
  { name: 'wechat', label: '微信', logo: wechatLogo, identity: '林嘉' },
  { name: 'qq', label: 'QQ', logo: qqLogo, identity: 'Jia' },
  { name: 'github', label: 'GitHub', logo: githubLogo, identity: 'jia-dev' },
  { name: 'google', label: 'Google', logo: googleLogo, identity: 'Jia Lin' },
  { name: 'apple', label: 'Apple', logo: appleLogo, identity: 'Jia' },
  { name: 'x', label: 'X', logo: xLogo, identity: 'jia_lin' }
]
export const getProvider = (name: ProviderName) => providers.find((provider) => provider.name === name)!
export const environments: { value: Environment; label: string }[] = [
  { value: 'mini', label: '微信小程序' },
  { value: 'half', label: '小程序 · 半屏' },
  { value: 'mobile', label: '手机浏览器' },
  { value: 'wechat', label: '微信内置浏览器' },
  { value: 'desktop', label: '桌面浏览器' },
  { value: 'native', label: 'iOS 系统认证窗口' }
]

export type ReferenceState = { key: string; label: string; group: string; groupTitle: string; index: number }
function group(code: string, title: string, labels: string) {
  return {
    code,
    title,
    states: labels.split('|').map(
      (label, index): ReferenceState => ({
        key: `${code}-${String(index + 1).padStart(2, '0')}`,
        label,
        group: code,
        groupTitle: title,
        index: index + 1
      })
    )
  }
}

// State identifiers follow PR #3927's UI reference, so review links stay recognizable.
export const referenceGroups = [
  group(
    'F01',
    '登录方式选择',
    '微信小程序|密码登录|等待微信验证|处理中|验证取消|验证失败|验证超时|已有会话|使用其他账号|主小程序内部|密码可见|检查微信验证进度'
  ),
  group(
    'F02',
    '账号交互与授权',
    '切换账号|创建或绑定账号|创建新账号|验证已有账号|用密码验证|选择绑定目标|验证当前账号|绑定并切换账号|验证账号不符|绑定到当前账号|确认绑定|绑定后授权|需要重新验证|确认授权|微信登录后授权|用户名不合法|显示名为空|创建后确认授权|固定账号的密码验证|已有授权时确认账号|已有授权撤销|未验证到已有账号|使用第三方资料创建|首次使用该平台|更多操作·创建账号|更多操作·确认绑定|更多操作·用密码验证|创建后将切换账号|使用默认头像'
  ),
  group(
    'F03',
    '发起协助认证',
    '验证已有账号|链接已复制|绑定微信|内置浏览器使用 Google|小程序使用 GitHub|解绑前验证|原生应用使用微信|更多操作·绑定微信|验证目标账号'
  ),
  group(
    'F04',
    '等待与重试',
    '校验码丢失|检查状态|等待返回|检查进度|认证过期|结果处理中|更多操作|验证失败后返回|取消验证后返回|提供方已停用|停用后验证过期|微信等待中|等待用户检查结果|微信验证待检查|微信验证超时|网页加载后校验码丢失|更多操作·已配对|绑定前微信停用'
  ),
  group(
    'F05',
    '核对请求与配对',
    '验证已有账号|已填写校验码|空校验码|校验码不符|绑定微信|浏览器不支持认证|小程序登录|解绑验证|登录|仅剩一次尝试|微信配对码不符'
  ),
  group('F06', '继续验证', '已配对|微信认证中断|等待第三方返回'),
  group(
    'F07',
    '协助入口结果',
    '验证完成|已取消|验证失败|处理中|已过期|微信验证完成|微信配对已失效|微信验证失败|微信验证处理中|取消微信验证|其他实例打开已配对链接'
  ),
  group(
    'F08',
    '确认使用认证结果',
    '验证已有账号|绑定微信|确认认证结果|解绑前确认|登录前确认|更多操作|待确认时提供方停用|确认前微信停用|验证指定目标'
  ),
  group(
    'F09',
    '恢复调用关系',
    '调用关系丢失|仍可绑定|绑定完成|恢复后授权|需要重新发起登录|链接过期但交互有效|登录中断|创建中断|确认授权前中断|协助认证中断|中断后创建完成|中断后已登录|验证时调用关系丢失|切换时调用关系丢失|调用中断时重新验证'
  ),
  group(
    'F10',
    '异常与终态',
    '调用来源不符|交互已过期|无法返回|取消登录|调用与交互均已失效|网页绑定交互过期|系统认证交互过期|本地登录已取消|本地登录已过期'
  ),
  group(
    'F11',
    '半屏与全屏',
    '半屏登录|半屏授权|半屏密码登录|全屏回退|半屏绑定选择|半屏协助认证|半屏创建账号|半屏验证账号|半屏核对结果'
  ),
  group('F12', '主小程序账号设置', '账号设置|已退出账号'),
  group(
    'F13',
    '网页与系统认证窗口',
    '桌面网页|手机网页|网页账号管理|绑定第三方账号|验证网页账号|确认绑定微信|确认解绑|浏览器重新登录|系统认证窗口|原生应用授权|手机网页密码登录|已绑定账号验证|绑定后返回列表|解绑后返回列表|解绑前验证已过期|第三方账号重复绑定|第三方账号归属冲突|手机浏览器等待认证|更多操作·解绑|退出账号|绑定前重新验证|重新验证后确认绑定'
  )
]
export const referenceStates = referenceGroups.flatMap((item) => item.states)

export const scenes = [
  [
    '01',
    '登录时绑定微信账号',
    'F02-02',
    '使用尚未绑定的微信账号登录，通过 GitHub 验证已有账号，再分别确认绑定和授权。'
  ],
  ['02', '浏览器绑定微信账号', 'F13-03', '主小程序只验证微信身份，回到原浏览器验证当前账号并确认绑定。'],
  ['03', '微信内使用 Google', 'F13-02', '在系统浏览器中完成 Google 验证，再回到微信内的原页面。'],
  ['03a', '浏览器不支持认证', 'F05-06', '配对前改用受支持的浏览器，继续使用原链接和校验码。'],
  ['04', '小程序使用 GitHub', 'F01-01', '浏览器只负责 GitHub 认证，回到主小程序继续账号操作和授权。'],
  ['05', '解绑前验证账号', 'F13-07', '验证当前账号后解除 GitHub 绑定，至少保留一个可用于登录的第三方账号。'],
  ['06', '协助结果待确认', 'F08-01', '刚验证的是 GitHub，待绑定的仍是微信。确认使用后还需确认绑定。'],
  ['07', '主小程序登录', 'F01-01', '微信在小程序内验证，其他第三方方式前往系统浏览器，密码在当前入口输入。'],
  ['08', '首次微信登录', 'F02-02', '微信小程序不提供昵称和头像，可使用默认资料创建账号或绑定已有账号。'],
  ['09', '普通桌面浏览器', 'F13-01', '在当前浏览器完成登录、账号选择和授权；微信使用网站扫码。'],
  ['10', '微信内置浏览器', 'F13-02', '微信使用服务号网页授权；Google 前往系统浏览器。'],
  ['11', '当前账号与认证不符', 'F02-01', '分别展示当前账号和验证到的账号，由用户明确确认切换。'],
  ['12', '跨平台复用授权', 'F02-20', '已有授权覆盖本次请求时，确认使用当前账号继续访问 XAtom。'],
  ['13', '应用请求新增权限', 'F02-14', '展示本次请求的全部权限，新增权限单独标记，允许或拒绝均可到达。'],
  ['14', '已绑定的账号', 'F13-03', '在 Account Web 查看、绑定和解绑第三方账号。'],
  ['15', '跨小程序全屏授权', 'F01-01', '从 XAtom 打开 XBuilder 主小程序，完成授权后返回原业务页面。'],
  ['16', '半屏与全屏回退', 'F11-01', '半屏中保留完整信息与操作，也可切换到全屏查看。'],
  ['17', '主小程序内部授权', 'F01-10', 'XBuilder 产品模块打开本地 Account 页面，结果交给原产品模块。'],
  ['17a', '单独退出账号', 'F12-01', '只退出主小程序中的 XBuilder 账号，产品模块的登录状态不受影响。'],
  ['18', '内嵌网页独立授权', 'F01-01', '为原业务网页打开授权页，完成后只返回原网页。'],
  ['19', '宿主不支持授权', 'F13-08', '改在系统浏览器重新登录，浏览器中的结果不传回小程序。'],
  ['20', '调用来源不符', 'F10-01', '无法确认来源时不开始交互，也不提供向不可信来源返回的操作。'],
  ['21', '校验码已丢失', 'F04-01', '先检查原验证是否已完成；重新发起会替换旧链接和校验码。'],
  ['22', '配对后重新打开', 'F06-01', '同一协助入口恢复已配对状态，由用户选择继续验证。'],
  ['23', '微信认证中断', 'F06-02', '认证中断后等待用户继续，不自动重复调用微信。'],
  ['24', '等待第三方返回', 'F06-03', '已打开第三方页面时，继续原验证或回到发起入口重新发起。'],
  ['25', '认证尝试过期', 'F07-05', '原交互仍有效，可在发起入口重新发起认证。'],
  ['26', '调用关系丢失', 'F09-01', '仍可完成账号绑定；恢复原调用关系后再授权，已完成的绑定予以保留。'],
  ['27', '原授权链接已过期', 'F09-05', '调用关系无法恢复时回到 XAtom 重新登录，不必重新绑定账号。'],
  ['28', '链接过期但交互有效', 'F09-06', '仍在有效的原授权页时，可以直接允许或拒绝本次请求。'],
  ['29', '应用等待回调', 'F09-03', '在原应用继续原请求、重新发起登录或取消。'],
  ['30', '交互已过期', 'F10-02', '交互不可恢复，通过仍可信的返回入口通知原应用。'],
  ['31', '回调未送达', 'F10-03', '不重复交付授权结果，引导用户回到 XAtom 重新登录。'],
  ['31a', '无法恢复原交互', 'F10-03', '无法恢复或返回结果时，明确提示用户自行回到原应用。'],
  ['32', '兑换结果未知', 'F10-03', '原应用先检查自己的登录结果，无法恢复时重新登录。'],
  ['33', '网页实例已变化', 'F10-03', '原网页被替换后，结果不会交给新页面。'],
  ['34', 'XAtom iOS 登录', 'F13-09', '登录和授权在系统认证窗口内完成，关闭窗口与拒绝授权分开演示。']
].map(([id, title, initial, description]) => ({ id, title, initial, description }))
