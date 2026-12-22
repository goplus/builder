export const corePageSections = [
  { title: '登录入口', codes: ['F01', 'F02'] },
  { title: '跨入口认证', codes: ['F03', 'F04', 'F05', 'F06', 'F07', 'F08'] },
  { title: '中断与返回', codes: ['F09', 'F10'] },
  { title: '平台布局', codes: ['F11', 'F12', 'F13'] }
] as const

export const corePages = [
  {
    code: 'F01',
    title: '登录方式选择',
    reference: 'F01-01',
    description: '选择当前入口可用的登录方式，区分本地验证与需要前往其他入口的验证。',
    container: 'mini'
  },
  {
    code: 'F02',
    title: '账号交互与授权',
    reference: 'F02-14',
    description: '账号确认后，核对所用账号、请求方与权限。本轮先展示确认授权主画面。',
    container: 'mini'
  },
  {
    code: 'F03',
    title: '发起协助认证',
    reference: 'F03-01',
    description: '在发起入口说明验证用途、前往位置与返回方式，并展示校验码。',
    container: 'mini'
  },
  {
    code: 'F04',
    title: '等待与重试',
    reference: 'F04-03',
    description: '发起入口保留原操作，展示等待进度，并提供检查结果与重新发起的入口。',
    container: 'mini'
  },
  {
    code: 'F05',
    title: '核对请求与配对',
    reference: 'F05-01',
    description: '在协助入口核对平台、用途、发起入口与请求方，再输入原页面的校验码。',
    container: 'browser'
  },
  {
    code: 'F06',
    title: '继续验证',
    reference: 'F06-01',
    description: '已配对的协助入口恢复未完成的认证，无需再次输入校验码。',
    container: 'browser'
  },
  {
    code: 'F07',
    title: '协助入口结果',
    reference: 'F07-01',
    description: '告知第三方验证已完成，并引导用户回到发起入口继续原操作。',
    container: 'browser'
  },
  {
    code: 'F08',
    title: '确认使用认证结果',
    reference: 'F08-01',
    description: '回到发起入口核对刚验证的第三方身份，由用户确认是否采用本次结果。',
    container: 'mini'
  },
  {
    code: 'F09',
    title: '恢复调用关系',
    reference: 'F09-03',
    description: '原调用关系中断时保留已完成的账号操作，恢复后再继续授权。',
    container: 'mini'
  },
  {
    code: 'F10',
    title: '异常与终态',
    reference: 'F10-02',
    description: '明确说明本次请求无法继续的原因，并在可信时提供返回原应用的入口。',
    container: 'mini'
  },
  {
    code: 'F11',
    title: '半屏与全屏',
    reference: 'F11-01',
    description: '半屏中保留完整账号内容与退出方式；全屏沿用 F01 的相同内容。',
    container: 'half'
  },
  {
    code: 'F12',
    title: '主小程序账号设置',
    reference: 'F12-01',
    description: '查看当前 XBuilder 账号，并明确单独退出主小程序账号的影响。',
    container: 'mini'
  },
  {
    code: 'F13',
    title: '网页与系统认证窗口',
    reference: 'F13-01',
    description: '沿用已有网页登录组件；本轮先展示桌面网页主画面，系统窗口复用账号内容。',
    container: 'desktop'
  }
] as const

export type CorePageCode = (typeof corePages)[number]['code']
export const getCorePage = (code: unknown) => corePages.find((page) => page.code === code) ?? corePages[0]
