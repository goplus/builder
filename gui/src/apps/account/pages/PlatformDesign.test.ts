import { enableAutoUnmount, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { UIConfigProvider } from '@/components/ui'
import { getUIConfig } from '@/setup/i18n'
import { createI18n } from '@/utils/i18n'
import PlatformDesign from './PlatformDesign.vue'

enableAutoUnmount(afterEach)
afterEach(() => history.replaceState(null, '', '/'))

function openPreview(scene = 'login') {
  history.replaceState(null, '', `/platform-preview.html?scene=${scene}&review=1`)
  const i18n = createI18n({ lang: 'zh' })
  const wrapper = mount(UIConfigProvider, {
    props: { config: getUIConfig(i18n) },
    global: { plugins: [i18n] },
    slots: { default: PlatformDesign }
  })
  async function click(label: string) {
    const button = wrapper.findAll('button').find((b) => b.text() === label || b.attributes('aria-label') === label)
    expect(button, label).toBeDefined()
    await button!.trigger('click')
  }
  return { wrapper, click }
}

describe('Cross-platform account preview', () => {
  it('opens web sign-in for the retired picker URL and resets without changing language', async () => {
    const { wrapper, click } = openPreview('platforms')
    expect(location.search).toContain('scene=login')
    expect(wrapper.text()).not.toContain('跨平台登录')
    const methods = () =>
      wrapper
        .get('section')
        .findAll('button')
        .map((button) => button.text())
        .filter(Boolean)
    expect(methods()).toEqual(['使用微信登录', '使用 QQ 登录', '更多登录方式'])
    await click('English')
    await click('More sign-in options')
    expect(methods()).toEqual(['Sign in with GitHub', 'Sign in with Google', 'Sign in with a password', 'Back'])
    await click('Back')
    expect(methods()).toEqual(['Sign in with WeChat', 'Sign in with QQ', 'More sign-in options'])
    await click('More sign-in options')
    await click('Reset')
    expect(methods()).toEqual(['Sign in with WeChat', 'Sign in with QQ', 'More sign-in options'])
  })

  it.each([
    ['wechat', '更多登录方式'],
    ['ios', '使用 XBuilder 账号登录'],
    ['android', '使用 XBuilder 账号登录'],
    ['assist', '复制并打开浏览器']
  ])('resets %s to its own initial state', async (scene, method) => {
    const { wrapper, click } = openPreview(scene)
    const initial = wrapper.get('section').text()
    await click(method)
    await click('模拟中断')
    await click('重置')
    expect(wrapper.get('section').text()).toBe(initial)
    expect(location.search).toContain('scene=' + scene)
  })

  it.each([
    ['iOS', '系统认证窗口'],
    ['Android', '系统浏览器']
  ])('resumes %s without treating an interruption as consent', async (platform, context) => {
    const { wrapper, click } = openPreview(platform.toLowerCase())
    expect(wrapper.get('h1').text()).toBe('登录 XAtom')
    expect(wrapper.get('section p').text()).toContain(context)
    expect(wrapper.get('section').findAll('button')).toHaveLength(1)
    await click('使用 XBuilder 账号登录')
    expect(wrapper.get('section').text()).toContain(platform + ' · ' + context)
    await click('模拟中断')
    await click('继续上一步')
    expect(wrapper.get('h1').text()).toContain('用这个账号登录 XAtom')
    await click('允许并登录')
    expect(wrapper.get('h1').text()).toBe('已允许访问')
    await click('返回 XAtom')
    expect(wrapper.get('h1').text()).toBe('已登录 XAtom')
  })

  it('restarts system browser sign-in after an expired request', async () => {
    const { wrapper, click } = openPreview('android')
    await click('使用 XBuilder 账号登录')
    await click('模拟中断')
    await click('模拟过期')
    expect(wrapper.find('section').text()).not.toContain('继续上一步')
    await click('重新登录')
    await click('使用 XBuilder 账号登录')
    expect(wrapper.text()).toContain('@lin_jia')
    await click('暂不登录')
    await click('返回 XAtom')
    expect(wrapper.get('h1').text()).toBe('已拒绝访问')
  })

  it('opens the signed-out mini program and keeps password sign-in local', async () => {
    const { wrapper, click } = openPreview('wechat')
    const section = () => wrapper.get('section').text()
    expect(wrapper.get('h1').text()).toBe('使用 XBuilder 账号登录 XAtom')
    expect(section()).not.toContain('登录后继续前往 XAtom')
    await click('English')
    expect(wrapper.get('h1').text()).toBe('Sign in to XAtom with your XBuilder account')
    expect(section()).not.toContain('Sign in to continue to XAtom')
    const hints = () =>
      wrapper.findAll('section li').map((item) => (item.find('p').exists() ? item.get('p').text() : ''))
    expect(hints()).toEqual(['', 'Browser verification required'])
    await click('More sign-in options')
    expect(hints()).toEqual(['Browser verification required', 'Browser verification required', ''])
    await click('Back')
    await click('简体中文')
    expect(section()).toContain('使用微信登录')
    expect(hints()).toEqual(['', '需在浏览器中验证'])
    expect(section()).toContain('使用 QQ 登录')
    expect(section()).not.toContain('GitHub')
    await click('更多登录方式')
    expect(hints()).toEqual(['需在浏览器中验证', '需在浏览器中验证', ''])
    expect(section()).toContain('使用 GitHub 登录')
    await click('使用密码登录')
    expect(wrapper.find('input[type="password"]').exists()).toBe(true)
    expect(section()).not.toContain('校验码')
  })

  it('keeps cancellation at the mini program login entry when returning from verification', async () => {
    const { wrapper, click } = openPreview('wechat')
    await click('使用 QQ 登录')
    expect(wrapper.find('[aria-label="取消登录"]').exists()).toBe(false)
    await click('复制并打开浏览器')
    expect(wrapper.find('[aria-label="取消登录"]').exists()).toBe(false)
    await click('返回')
    await click('返回')
    await click('取消登录')
    expect(wrapper.get('h1').text()).toBe('已取消登录')
  })

  it('copies the current code before opening the browser', async () => {
    const { wrapper, click } = openPreview('assist')
    await click('换一个')
    const code = wrapper.get('strong').text()
    await click('复制并打开浏览器')
    expect(await navigator.clipboard.readText()).toBe(code)
    expect(wrapper.get('h1').text()).toBe('粘贴刚才复制的校验码')
    await click('English')
    expect(wrapper.get('h1').text()).toBe('Paste the code you just copied')
    expect(wrapper.get('input').element.value).toBe('')
  })

  it('keeps the code visible when copying fails and allows manual entry', async () => {
    using copy = vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('Denied'))
    const { wrapper, click } = openPreview('assist')
    await click('English')
    expect(wrapper.get('h1').text()).toBe('Verify your account')
    expect(wrapper.text()).toContain('Paste the code in your browser and verify with GitHub.')
    await click('Copy and open browser')
    expect(wrapper.text()).not.toContain('Paste the code')
    expect(wrapper.get('strong').text()).toBe('VFKQ WXRP')
    expect(wrapper.get('[role="status"]').text()).toContain('Write down')
    await click('Open browser')
    expect(wrapper.get('h1').text()).toBe('Enter the code you wrote down')
    expect(copy).toHaveBeenCalledTimes(1)
    await wrapper.get('input').setValue('VFKQ WXRP')
    await wrapper.get('form').trigger('submit')
    expect(wrapper.get('h1').text()).toContain('verified')
  })

  it.each(['QQ', 'GitHub', 'Google'])(
    'keeps the selected %s identity through browser verification',
    async (provider) => {
      const { wrapper, click } = openPreview('wechat')
      if (provider !== 'QQ') await click('更多登录方式')
      await click('使用 ' + provider + ' 登录')
      expect(wrapper.get('h1').text()).toBe('验证你的账号')
      expect(wrapper.text()).toContain(`在浏览器中粘贴校验码，使用 ${provider} 完成验证。`)
      await click('复制并打开浏览器')
      await wrapper.get('input').setValue('VFKQ WXRP')
      await wrapper.get('form').trigger('submit')
      await click('返回 XBuilder 小程序')
      expect(wrapper.get('h1').text()).toContain(provider)
      await click('确认使用')
      expect(wrapper.get('h1').text()).toContain('用这个账号登录 XAtom')
      expect(wrapper.text()).toContain(provider === 'Google' ? '@alex_c' : '@lin_jia')
    }
  )

  it('clears a wrong code on return and links only the account verified on retry', async () => {
    const { wrapper, click } = openPreview('assist')
    await click('复制并打开浏览器')
    await wrapper.get('input').setValue('wrong')
    await wrapper.get('form').trigger('submit')
    expect(wrapper.find('[role="alert"]').exists()).toBe(true)
    await click('返回')
    for (const username of ['lin_jia', 'alex_c']) {
      const code = wrapper.get('strong').text()
      await click('复制并打开浏览器')
      expect(wrapper.get('input').element.value).toBe('')
      expect(wrapper.find('[role="alert"]').exists()).toBe(false)
      await wrapper.get('input').setValue(code)
      await wrapper.get('form').trigger('submit')
      expect(wrapper.get('section').findAll('button')).toHaveLength(1)
      await click('返回 XBuilder 小程序')
      expect(wrapper.text()).toContain('@' + username)
      if (username === 'lin_jia') await click('换一个账号')
    }
    expect(wrapper.text()).toContain('微信 · 林嘉')
    await click('确认添加微信')
    expect(wrapper.text()).toContain('@alex_c')
    expect(wrapper.text()).toContain('XAtom 可以查看')
    await click('暂不登录')
    expect(wrapper.get('h1').text()).toBe('已拒绝访问')
  })

  it('returns to the caller without signing in when canceled', async () => {
    const { wrapper, click } = openPreview('wechat')
    await click('取消登录')
    await click('返回 XAtom')
    expect(wrapper.get('h1').text()).toBe('已取消登录')
  })
})
