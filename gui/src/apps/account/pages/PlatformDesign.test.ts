import { enableAutoUnmount, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { UIConfigProvider } from '@/components/ui'
import { getUIConfig } from '@/setup/i18n'
import { createI18n } from '@/utils/i18n'
import PlatformDesign from './PlatformDesign.vue'

enableAutoUnmount(afterEach)
afterEach(() => history.replaceState(null, '', '/'))

function openPreview() {
  history.replaceState(null, '', '/platform-preview.html?scene=platforms&review=1')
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
  it('resets an interrupted sign-in to the platform picker', async () => {
    const { wrapper, click } = openPreview()
    await click('iOS')
    await click('在系统认证窗口登录')
    await click('模拟中断')
    await click('重置')
    expect(wrapper.get('h1').text()).toBe('跨平台登录')
    expect(wrapper.get('section').text()).not.toContain('继续上一步')
    await click('微信小程序')
    expect(wrapper.get('section').text()).toContain('使用微信登录')
  })

  it.each([
    ['iOS', '在系统认证窗口登录'],
    ['Android', '在系统浏览器登录']
  ])('resumes %s without treating an interruption as consent', async (platform, method) => {
    const { wrapper, click } = openPreview()
    await click(platform)
    await click(method)
    await click('模拟中断')
    await click('继续上一步')
    expect(wrapper.get('h1').text()).toContain('用这个账号登录 XAtom')
    await click('允许访问')
    expect(wrapper.get('h1').text()).toBe('已允许访问')
    await click('返回 XAtom')
    expect(wrapper.get('h1').text()).toBe('已登录 XAtom')
  })

  it('keeps app and browser sessions separate after an expired request', async () => {
    const { wrapper, click } = openPreview()
    await click('Android')
    await click('打开 XBuilder App 登录')
    expect(wrapper.text()).toContain('@alex_c')
    await click('模拟中断')
    await click('模拟过期')
    expect(wrapper.find('section').text()).not.toContain('继续上一步')
    await click('重新登录')
    await click('在系统浏览器登录')
    expect(wrapper.text()).toContain('@lin_jia')
    await click('拒绝访问')
    await click('返回 XAtom')
    expect(wrapper.get('h1').text()).toBe('已拒绝访问')
  })

  it('returns to the caller without signing in when canceled', async () => {
    const { wrapper, click } = openPreview()
    await click('微信小程序')
    await click('使用微信登录')
    await click('取消登录')
    await click('返回 XAtom')
    expect(wrapper.get('h1').text()).toBe('已取消登录')
  })
})
