import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import AccountConsent from './AccountConsent.vue'

function consentProps() {
  return {
    en: false,
    appName: 'XBuilder',
    appLogo: '/logo.svg',
    name: '林嘉',
    username: 'lin_jia',
    avatar: 'J',
    mode: 'first' as const,
    permissions: ['查看账号资料'],
    notice: null,
    allowSwitch: true
  }
}

describe('AccountConsent', () => {
  it('identifies the requesting app and account and waits for an explicit decision', async () => {
    const props = consentProps()
    const wrapper = mount(AccountConsent, { props })
    expect(wrapper.get('h1[tabindex="-1"]').text()).toBe('允许 XBuilder 访问吗？')
    expect(wrapper.get('img').attributes('src')).toBe(props.appLogo)
    expect(wrapper.text()).toContain('林嘉')
    expect(wrapper.text()).toContain('@lin_jia')
    expect(wrapper.get('li').text()).toBe('查看账号资料')
    expect(wrapper.find('[role="status"]').exists()).toBe(false)
    const [switchAccount, approve, decline] = wrapper.findAll('button')
    expect([switchAccount.text(), approve.text(), decline.text()]).toEqual(['切换账号', '允许访问', '拒绝访问'])
    await switchAccount.trigger('click')
    expect(wrapper.emitted('switchAccount')).toEqual([[]])
    expect(wrapper.emitted('approve')).toBeUndefined()
    expect(wrapper.emitted('decline')).toBeUndefined()
    await approve.trigger('click')
    expect(wrapper.emitted('approve')).toEqual([[]])
    await decline.trigger('click')
    expect(wrapper.emitted('decline')).toEqual([[]])
    wrapper.unmount()
  })

  it('lists the full request for expanded access and explains what declining preserves', async () => {
    const permissions = ['查看账号资料', '查看项目']
    const wrapper = mount(AccountConsent, { props: { ...consentProps(), mode: 'expanded', permissions } })
    expect(wrapper.get('h1').text()).toBe('XBuilder 申请更多权限')
    expect(wrapper.findAll('li').map((item) => item.text())).toEqual(permissions)
    expect(wrapper.get('[role="status"]').text()).toContain('不会撤销已有授权')
    await wrapper.setProps({ notice: 'GitHub 已绑定。' })
    expect(wrapper.get('[role="status"]').text()).toBe('GitHub 已绑定。拒绝访问不会撤销这项操作或已有授权。')
    wrapper.unmount()
  })

  it('asks only for confirmation when existing permissions cover the request', async () => {
    const wrapper = mount(AccountConsent, {
      props: { ...consentProps(), en: true, mode: 'covered', allowSwitch: false, appName: 'XAtom', appLogo: null }
    })
    expect(wrapper.get('h1').text()).toBe('Continue to XAtom?')
    expect(wrapper.text()).toContain('@lin_jia')
    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.find('ul').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('查看账号资料')
    expect(wrapper.emitted('approve')).toBeUndefined()
    const buttons = wrapper.findAll('button')
    expect(buttons.map((button) => button.text())).toEqual(['Continue', 'Cancel'])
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
    expect(wrapper.get('[role="status"]').text()).toBe('账号已创建。拒绝访问不会撤销这项操作。')
    await wrapper.setProps({ en: true, notice: 'Account created.', permissions: ['View your profile'] })
    expect(wrapper.get('h1').text()).toBe('Allow XBuilder access?')
    expect(wrapper.get('li').text()).toBe('View your profile')
    expect(wrapper.get('[role="status"]').text()).toBe('Account created. Declining won’t undo this change.')
    await wrapper.setProps({ mode: 'covered' })
    expect(wrapper.get('[role="status"]').text()).toBe('Account created. Canceling won’t undo this change.')
    expect(wrapper.find('ul').exists()).toBe(false)
    await wrapper.setProps({ notice: '', appLogo: '', avatar: '' })
    expect(wrapper.find('[role="status"]').exists()).toBe(false)
    expect(wrapper.findAll('img')).toHaveLength(1)
    wrapper.unmount()
  })
})
