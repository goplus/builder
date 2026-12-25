import type { Scene } from './account-preview'

type Copy = [string, string]
const progress: Copy = ['登录进度已更新，请核对当前账号。', 'Sign-in progress changed. Check the current account.']
const expired: Copy = ['验证已过期，请重新验证。', 'Verification expired. Verify again.']
export const feedback: Partial<Record<Scene, Copy>> = {
  'H01-04': [
    '当前浏览器仅支持 GitHub、Google 和密码登录。',
    'This browser supports only GitHub, Google and password sign-in.'
  ],
  'H01-05': ['当前浏览器无法登录，请换个浏览器试试。', 'You can’t sign in here. Try another browser.'],
  'H01-08': ['已取消验证，请重新选择登录方式。', 'Verification canceled. Choose a sign-in method.'],
  'H01-14': ['已退出登录。', 'Signed out.'],
  'H01-16': progress,
  'H01-16-guest': ['登录进度已更新，请重新选择登录方式。', 'Sign-in progress changed. Choose a sign-in method again.'],
  'H05-07': [
    '提交时发现用户名已被占用，其他资料已保留。',
    'This username was taken during submission. Your other details are saved.'
  ],
  'H05-08': [
    '头像保存失败，请重新提交或选择默认头像。',
    'Could not save your picture. Submit again or choose the default.'
  ],
  'H05-16': ['创建进度已更新，请核对资料后再提交。', 'Progress changed. Check your details before submitting.'],
  'H07-08': [
    '当前账号没有可用的验证方式，请联系管理员。',
    'No verification methods available for this account. Contact your administrator.'
  ],
  'H07-11': ['请再次验证当前账号。', 'Verify the current account again.'],
  'H07-12': ['已在其他页面更改绑定选择，请核对账号。', 'The selection changed on another page. Check the account.'],
  'H07-13': ['解绑前的验证已过期，请重新验证。', 'Verify again before unlinking. Your verification expired.'],
  'H07-18': [
    '验证的账号与所选账号不符，请使用所选账号重新验证。',
    'The accounts don’t match. Verify with the selected account.'
  ],
  'H07-19': ['提交时验证已失效，请重新验证后再绑定。', 'Verification expired during submission. Verify again to link.'],
  proofExpired: expired,
  'H08-07': ['请确认绑定到刚刚验证的指定账号。', 'Check the account you just verified before linking.'],
  'H08-08': expired,
  'H09-09': ['当前账号已切换，已刷新绑定列表。', 'Account switched. The linked accounts have been refreshed.'],
  'H09-10': [
    '其他登录方式已解绑，无法解绑最后一种登录方式。',
    'Other methods were removed. You must keep one sign-in method.'
  ],
  'H09-13': ['绑定请求已过期，请重新发起绑定。', 'Link request expired. Start linking again.'],
  'H11-04': expired,
  'H11-05': ['登录方式已变更，请重新核对保留的登录方式。', 'Sign-in methods changed. Check which ones you’ll keep.'],
  'H12-02': progress
}

const restart: Copy = ['请从应用重新发起登录。', 'Start sign-in again from the app.']
const retry: Copy = ['请重新登录。', 'Sign in again.']
export const recovery: Partial<Record<Scene, { title: Copy; body: Copy; action?: 'app' | 'local' | 'login' }>> = {
  'H14-03': {
    title: ['服务暂时不可用', 'Service temporarily unavailable'],
    body: ['请返回应用，稍后再试。', 'Return to the app and try again later.'],
    action: 'app'
  },
  'H14-04': { title: ['无法完成请求', 'Request failed'], body: restart, action: 'app' },
  'H14-05': { title: ['登录链接无效', 'Invalid sign-in link'], body: restart },
  'H14-06': {
    title: ['无法确认应用来源', 'Unknown app origin'],
    body: ['无法安全返回，请关闭此页面并从应用重新登录。', 'Close this page and sign in from the app again.']
  },
  'H14-08': {
    title: ['已取消登录', 'Sign-in canceled'],
    body: ['你可以随时重新登录。', 'You can sign in again anytime.'],
    action: 'local'
  },
  'H14-09': {
    title: ['账号已创建', 'Account created'],
    body: ['登录状态已失效，请使用新账号重新登录。', 'Your session ended. Sign in with your new account.'],
    action: 'login'
  },
  'H14-10': {
    title: ['授权已完成', 'Authorization complete'],
    body: ['请返回应用继续。', 'Return to the app to continue.']
  },
  'H14-11': { title: ['正在恢复登录进度', 'Resuming sign-in'], body: ['请稍候…', 'Please wait…'] },
  'H14-12': { title: ['找不到本次登录请求', 'Sign-in request not found'], body: restart },
  'H14-13': { title: ['登录请求已过期', 'Sign-in request expired'], body: retry, action: 'local' },
  'H14-14': { title: ['登录状态已变更', 'Session changed'], body: restart },
  'H14-15': { title: ['本次登录已失效', 'Sign-in is no longer valid'], body: retry, action: 'local' },
  'H14-16': { title: ['无法完成登录请求', 'Sign-in request failed'], body: retry, action: 'local' },
  'H14-17': {
    title: ['服务暂时不可用', 'Service temporarily unavailable'],
    body: ['请稍后重新登录。', 'Try signing in again later.'],
    action: 'local'
  }
}
