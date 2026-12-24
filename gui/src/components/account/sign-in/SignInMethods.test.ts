import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import type { IdentityProvider } from '@/apis/account'
import { createI18n } from '@/utils/i18n'

import { signInProviders } from './provider-button/provider'
import SignInMethods from './SignInMethods.vue'

const providers: IdentityProvider[] = [
  { name: 'apple', displayName: 'Apple', enabled: true },
  { name: 'google', displayName: 'Google', enabled: true },
  { name: 'x', displayName: 'X', enabled: true },
  { name: 'qq', displayName: 'QQ', enabled: true },
  { name: 'wechat', displayName: 'WeChat', enabled: true },
  { name: 'github', displayName: 'GitHub', enabled: true }
]

describe('SignInMethods', () => {
  it('keeps deployment restrictions independent of the selected language', async () => {
    const i18n = createI18n({ lang: 'zh' })
    const wrapper = mount(SignInMethods, {
      props: { providers, domestic: true, secondary: false },
      global: { plugins: [i18n] }
    })
    const buttons = () => wrapper.findAll('button').map((b) => b.text())
    expect(wrapper.find('p').exists()).toBe(false)
    expect(buttons()).toEqual(['使用微信登录', '使用 QQ 登录', '更多登录方式'])
    await wrapper.setProps({ lastMethod: 'apple' })
    expect(wrapper.text()).not.toContain('上次使用')
    await wrapper.setProps({ lastMethod: 'qq' })
    expect(buttons()).toEqual(['使用微信登录', '使用 QQ 登录上次使用', '更多登录方式'])
    await wrapper.setProps({ lastMethod: 'github' })
    expect(buttons()).toEqual(['使用微信登录', '使用 QQ 登录', '更多登录方式'])
    await wrapper.findAll('button')[2].trigger('click')
    expect(wrapper.emitted('more')).toEqual([[]])
    await wrapper.setProps({ secondary: true })
    expect(buttons()).toEqual(['使用 GitHub 登录上次使用', '使用 Google 登录', '使用密码登录', '返回'])
    await wrapper.setProps({ lastMethod: 'password' })
    i18n.setLang('en')
    await wrapper.vm.$nextTick()
    expect(buttons()).toEqual([
      'Sign in with GitHub',
      'Sign in with Google',
      'Sign in with a passwordLast used',
      'Back'
    ])
    await wrapper.findAll('button')[3].trigger('click')
    expect(wrapper.emitted('back')).toEqual([[]])
    await wrapper.findAll('button')[0].trigger('click')
    expect(wrapper.emitted('provider')).toEqual([[providers[5]]])
    expect(wrapper.emitted('password')).toBeUndefined()
    wrapper.unmount()
  })

  it('keeps enabled providers in server order outside the domestic deployment', () => {
    const list = [{ ...providers[0], enabled: false }, ...providers.slice(1)]
    expect(signInProviders(list, false)).toEqual(providers.slice(1))
    expect(signInProviders(list, true).map((p) => p.name)).toEqual(['wechat', 'qq', 'github', 'google'])
    expect(list[1]).toEqual(providers[1])
  })

  it('keeps password sign-in reachable even without a usable provider', async () => {
    const wrapper = mount(SignInMethods, {
      props: { providers: providers.slice(0, 1), domestic: true, secondary: false },
      global: { plugins: [createI18n({ lang: 'en' })] }
    })
    expect(wrapper.find('p').exists()).toBe(false)
    expect(wrapper.findAll('button')).toHaveLength(1)
    await wrapper.get('button').trigger('click')
    expect(wrapper.emitted('password')).toEqual([[]])
    wrapper.unmount()
  })
})
