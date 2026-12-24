import { enableAutoUnmount, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { UIConfigProvider } from '@/components/ui'
import { getUIConfig } from '@/setup/i18n'
import { createI18n } from '@/utils/i18n'
import AccountDesign from './AccountDesign.vue'

enableAutoUnmount(afterEach)
afterEach(() => history.replaceState(null, '', '/'))

function openPreview() {
  history.replaceState(null, '', '/account-preview.html?scene=login&review=1')
  const i18n = createI18n({ lang: 'zh' })
  const wrapper = mount(UIConfigProvider, {
    props: { config: getUIConfig(i18n) },
    global: { plugins: [i18n] },
    slots: { default: AccountDesign }
  })
  async function click(label: string) {
    const button = wrapper.findAll('button').find((b) => b.text() === label || b.attributes('aria-label') === label)
    expect(button, label).toBeDefined()
    await button!.trigger('click')
  }
  return { wrapper, click }
}

describe('Account web preview', () => {
  it('keeps the review focused on web sign-in and account management', async () => {
    const { wrapper, click } = openPreview()
    const scenes = wrapper.findAll('option').map((o) => o.attributes('value'))
    expect(scenes).toContain('manage')
    expect(scenes).not.toContain('platforms')
    await click('更多登录方式')
    await click('使用密码登录')
    await click('返回')
    expect(wrapper.get('h1').text()).toBe('其他登录方式')
  })
})
