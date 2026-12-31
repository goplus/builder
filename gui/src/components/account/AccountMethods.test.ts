import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import { canRemove, type AccountMethod } from './account-method'
import AccountMethods from './AccountMethods.vue'
import AccountRemove from './AccountRemove.vue'

function method(id: string, data: Partial<AccountMethod> = {}): AccountMethod {
  return { id, provider: 'GitHub', nickname: null, avatar: null, boundAt: '2026-06-08', enabled: true, ...data }
}

const account = { en: false, username: 'lin_jia', name: '林嘉' }

describe('canRemove', () => {
  it('requires a matching identity and another active identity, even for disabled targets', () => {
    const active = method('a')
    const disabled = method('b', { enabled: false })
    expect(canRemove([active, method('c')], 'missing')).toBe(false)
    expect(canRemove([active, active], 'a')).toBe(false)
    expect(canRemove([disabled, method('c', { enabled: false })], 'b')).toBe(false)
    expect(canRemove([active, disabled], 'a')).toBe(false)
    expect(canRemove([active, disabled], 'b')).toBe(true)
  })
})

describe('AccountMethods', () => {
  it('distinguishes identities from the same provider and allows adding another', async () => {
    const methods = [method('a'), method('b', { boundAt: '2026-06-09' })]
    const wrapper = mount(AccountMethods, { props: { ...account, methods } })
    const buttons = wrapper.findAll('li button')
    expect(buttons[0].attributes('aria-label')).toBe('解绑 GitHub 绑定于 2026-06-08')
    expect(buttons[1].attributes('aria-label')).toBe('解绑 GitHub 绑定于 2026-06-09')
    await buttons[1].trigger('click')
    expect(wrapper.emitted('remove')).toEqual([['b']])
    expect(wrapper.text()).toContain('绑定第三方账号')
  })

  it('allows removing the disabled row but protects the last usable identity', async () => {
    const methods = [method('a', { provider: '微信' }), method('b', { enabled: false })]
    const wrapper = mount(AccountMethods, { props: { ...account, methods, canAdd: false } })
    const [active, disabled] = wrapper.findAll('li')
    expect(active.get('button').attributes('disabled')).toBeDefined()
    expect(disabled.text()).toContain('已停用')
    await disabled.get('button').trigger('click')
    expect(wrapper.emitted('remove')).toEqual([['b']])
    expect(wrapper.text()).toContain('至少保留一种可用的第三方登录方式。')
    expect(wrapper.text()).not.toContain('绑定第三方账号')
    await wrapper.setProps({ en: true })
    expect(active.text()).toContain('WeChat')
    expect(disabled.text()).toContain('Disabled')
  })

  it('shows the profile photo and falls back to the default avatar when loading fails', async () => {
    const methods = [method('a', { nickname: 'A'.repeat(80), avatar: '/preview', boundAt: '' })]
    const wrapper = mount(AccountMethods, { props: { ...account, methods, en: true } })
    const row = wrapper.get('li')
    expect(row.text()).toContain('A'.repeat(80))
    expect(row.text()).toContain('Link date unavailable')
    expect(row.get('img').attributes('src')).toBe('/preview')
    await row.get('img').trigger('error')
    expect(row.find('img[src="/preview"]').exists()).toBe(false)
    expect(row.get('.text-hint-1').text()).toBe('Link date unavailable')
    expect(row.find('.default-avatar').exists()).toBe(true)
  })

  it('allows a password-only user to add the first identity or sign out', async () => {
    const wrapper = mount(AccountMethods, { props: { ...account, methods: [] } })
    expect(wrapper.text()).toContain('还没有绑定第三方账号。')
    expect(wrapper.find('li').exists()).toBe(false)
    const [logout, add] = wrapper.findAll('button')
    await add.trigger('click')
    await logout.trigger('click')
    expect(wrapper.emitted('add')).toEqual([[]])
    expect(wrapper.emitted('logout')).toEqual([[]])
  })
})

describe('AccountRemove', () => {
  it('separates the target from retained identities and labels their availability', async () => {
    const methods = [
      method('a', { nickname: 'Alice' }),
      method('b', { nickname: 'Bob' }),
      method('c', { provider: '微信', enabled: false })
    ]
    const wrapper = mount(AccountRemove, { props: { methods, selectedId: 'b', en: true } })
    const [target, remaining] = wrapper.findAll('section')
    expect(target.text()).toContain('Bob')
    expect(remaining.text()).not.toContain('Bob')
    const [active, disabled] = remaining.findAll('li')
    expect(active.text()).toContain('Alice')
    expect(active.text()).toContain('Available')
    expect(disabled.text()).toContain('WeChat')
    expect(disabled.text()).toContain('Disabled')
    await wrapper.get('button').trigger('click')
    expect(wrapper.emitted('confirm')).toEqual([[]])
  })

  it('blocks confirmation if the retained identity is disabled or the target disappears', async () => {
    const methods = [method('a'), method('b')]
    const wrapper = mount(AccountRemove, { props: { methods, selectedId: 'a', en: false } })
    await wrapper.setProps({ methods: [method('a'), method('b', { enabled: false })] })
    expect(wrapper.get('button').attributes('disabled')).toBeDefined()
    await wrapper.setProps({ methods: [method('b')] })
    expect(wrapper.get('button').attributes('disabled')).toBeDefined()
    expect(wrapper.get('[role="alert"]').text()).toContain('请返回重新选择')
    expect(wrapper.emitted('confirm')).toBeUndefined()
  })
})
