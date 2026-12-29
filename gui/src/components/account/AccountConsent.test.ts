import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import AccountConsent from './AccountConsent.vue'
import AccountAvatar from './sign-in/AccountAvatar.vue'

function consentProps() {
  return {
    en: false,
    appName: 'XBuilder',
    firstParty: true,
    appLogo: '/logo.svg',
    name: '林嘉',
    username: 'lin_jia',
    mode: 'first' as const,
    permissions: [{ label: '查看账号资料' }],
    notice: null
  }
}

describe('AccountConsent', () => {
  it('identifies the requesting app and account and waits for an explicit decision', async () => {
    const props = consentProps()
    const wrapper = mount(AccountConsent, { props })
    expect(wrapper.get('h1[tabindex="-1"]').text()).toBe('用这个账号登录 XBuilder？')
    expect(wrapper.get('img').attributes('src')).toBe(props.appLogo)
    expect(wrapper.text()).toContain('林嘉')
    expect(wrapper.text()).toContain('@lin_jia')
    expect(wrapper.get('h2').text()).toBe('XBuilder 申请以下权限')
    expect(wrapper.get('li').text()).toBe('查看账号资料')
    expect(wrapper.find('[role="status"]').exists()).toBe(false)
    const [approve, decline] = wrapper.findAll('button')
    expect(wrapper.findAll('button').map((button) => button.text())).toEqual(['允许并登录', '取消登录'])
    expect(wrapper.emitted('approve')).toBeUndefined()
    expect(wrapper.emitted('decline')).toBeUndefined()
    await approve.trigger('click')
    expect(wrapper.emitted('approve')).toEqual([[]])
    expect(decline.classes()).toContain('link-boring')
    await decline.trigger('click')
    expect(wrapper.emitted('decline')).toEqual([[]])
    wrapper.unmount()
  })

  it('uses the same icon for missing and broken account photos and accepts a new photo', async () => {
    const wrapper = mount(AccountConsent, { props: consentProps() })
    const avatar = wrapper.getComponent(AccountAvatar)
    expect(avatar.text()).toBe('')
    expect(avatar.find('.default-avatar').exists()).toBe(true)
    await wrapper.setProps({ avatarUrl: '/profile.jpg' })
    expect(avatar.get('img').attributes('src')).toBe('/profile.jpg')
    await avatar.get('img').trigger('error')
    expect(avatar.find('img').exists()).toBe(false)
    expect(avatar.find('.default-avatar').exists()).toBe(true)
    await wrapper.setProps({ avatarUrl: '/new.jpg' })
    expect(avatar.get('img').attributes('src')).toBe('/new.jpg')
    wrapper.unmount()
  })

  it('lists the full request for expanded access and explains what declining preserves', async () => {
    const permissions = [{ label: '查看账号资料' }, { label: '查看项目', added: true }]
    const wrapper = mount(AccountConsent, { props: { ...consentProps(), mode: 'expanded', permissions } })
    expect(wrapper.get('h1').text()).toBe('XBuilder 申请更多权限')
    expect(wrapper.find('h2').exists()).toBe(false)
    const [existing, added] = wrapper.findAll('li')
    expect(existing.text()).toBe('查看账号资料')
    expect(added.text()).toContain('查看项目')
    expect(added.get('span').text()).toBe('新增')
    expect(wrapper.get('[role="status"]').text()).toContain('不会影响已授权的权限')
    await wrapper.setProps({ notice: 'GitHub 已绑定。' })
    expect(wrapper.get('[role="status"]').text()).toBe('GitHub 已绑定。拒绝本次申请，不会影响已授权的权限。')
    wrapper.unmount()
  })

  it('keeps explicit access choices for a third-party app', () => {
    const wrapper = mount(AccountConsent, {
      props: { ...consentProps(), appName: 'XAtom', firstParty: false }
    })
    expect(wrapper.findAll('button').map((button) => button.text())).toEqual(['允许访问', '拒绝访问'])
    wrapper.unmount()
  })

  it('asks only for confirmation when existing permissions cover the request', async () => {
    const wrapper = mount(AccountConsent, {
      props: { ...consentProps(), en: true, mode: 'covered', appName: 'XAtom', appLogo: null }
    })
    expect(wrapper.get('h1').text()).toBe('Continue to XAtom?')
    expect(wrapper.text()).toContain('林嘉')
    expect(wrapper.text()).not.toContain('@lin_jia')
    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.find('ul').exists()).toBe(false)
    expect(wrapper.find('ul').exists()).toBe(false)
    expect(wrapper.find('h2').exists()).toBe(false)
    expect(wrapper.emitted('approve')).toBeUndefined()
    const buttons = wrapper.findAll('button')
    expect(buttons.map((button) => button.text())).toEqual(['Continue', 'Cancel sign-in'])
    await buttons[1].trigger('click')
    expect(wrapper.emitted('decline')).toEqual([[]])
    expect(wrapper.emitted('approve')).toBeUndefined()
    await buttons[0].trigger('click')
    expect(wrapper.emitted('approve')).toEqual([[]])
    wrapper.unmount()
  })

  it('keeps the application name if the logo fails and updates the notice when the language changes', async () => {
    const wrapper = mount(AccountConsent, { props: { ...consentProps(), notice: '账号已创建。' } })
    await wrapper.get('img').trigger('error')
    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.get('h1').text()).toContain('XBuilder')
    expect(wrapper.get('[role="status"]').text()).toBe('账号已创建。')
    await wrapper.setProps({ en: true, notice: 'Account created.', permissions: [{ label: 'View your profile' }] })
    expect(wrapper.get('h1').text()).toBe('Sign in to XBuilder with this account?')
    expect(wrapper.get('h2').text()).toBe('XBuilder requests the following permissions')
    expect(wrapper.get('li').text()).toBe('View your profile')
    expect(wrapper.find('[role="status"] svg').exists()).toBe(true)
    expect(wrapper.get('[role="status"]').text()).toBe('Account created.')
    await wrapper.setProps({ mode: 'covered' })
    expect(wrapper.get('[role="status"]').text()).toBe('Account created.')
    expect(wrapper.find('ul').exists()).toBe(false)
    await wrapper.setProps({ notice: '', appLogo: '' })
    expect(wrapper.find('[role="status"]').exists()).toBe(false)
    expect(wrapper.find('img').exists()).toBe(false)
    wrapper.unmount()
  })
})
