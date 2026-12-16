import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createI18n } from '@/utils/i18n'

import PasswordSection from './PasswordSection.vue'

enableAutoUnmount(afterEach)

function mountSection(retryAfter: number | null = null) {
  const i18n = createI18n({ lang: 'en' })
  const wrapper = mount(PasswordSection, {
    props: { action: 'signInWithPassword', fixedTarget: false, busy: false, retryAfter },
    global: { plugins: [i18n] }
  })
  const submitButton = wrapper.get('button[type="submit"]')
  async function submit() {
    await wrapper.get('form').trigger('submit')
    await flushPromises()
  }
  return { wrapper, i18n, submitButton, submit }
}

describe('PasswordSection', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('disables submission and counts down until retry is allowed', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-07-14T00:00:00Z'))
    const { wrapper, submitButton, submit } = mountSection(Date.now() + 61_000)

    expect(submitButton.attributes('disabled')).toBeDefined()
    expect(submitButton.text()).toBe('Try again in 01:01')
    expect(wrapper.get('input[type="text"]').attributes('disabled')).toBeUndefined()
    expect(wrapper.get('input[type="password"]').attributes('disabled')).toBeUndefined()

    await wrapper.get('input[type="text"]').setValue('alice')
    await wrapper.get('input[type="password"]').setValue('password')
    await submit()
    expect(wrapper.emitted('submit')).toBeUndefined()

    await vi.advanceTimersByTimeAsync(1000)
    expect(submitButton.text()).toBe('Try again in 01:00')

    await vi.advanceTimersByTimeAsync(60_000)
    expect(submitButton.attributes('disabled')).toBeUndefined()
    expect(submitButton.text()).toBe('Sign in')

    await submit()
    expect(wrapper.emitted('submit')).toEqual([
      [{ action: 'signInWithPassword', username: 'alice', password: 'password' }]
    ])
  })

  it('disables controls during any request but only shows progress for a password submission', async () => {
    const { wrapper, submitButton, submit } = mountSection()
    await wrapper.get('input[type="text"]').setValue('alice')
    await wrapper.get('input[type="password"]').setValue('password')
    await wrapper.setProps({ busy: true })
    expect(submitButton.text()).toBe('Sign in')
    for (const control of wrapper.findAll('input, button')) expect(control.attributes('disabled')).toBeDefined()
    await submit()
    expect(wrapper.emitted('submit')).toBeUndefined()

    await wrapper.setProps({ busy: false })
    await submit()
    expect(wrapper.emitted('submit')).toEqual([
      [{ action: 'signInWithPassword', username: 'alice', password: 'password' }]
    ])
    await wrapper.setProps({ busy: true })
    expect(submitButton.text()).toBe('Signing in…')
    await wrapper.setProps({ busy: false })
    await wrapper.setProps({ busy: true })
    expect(submitButton.text()).toBe('Sign in')
  })

  it.each([true, false])('only asks for a username when proof has no fixed target (fixed: %s)', async (fixedTarget) => {
    const { wrapper, submitButton, submit } = mountSection()
    await wrapper.setProps({ action: 'proveWithPassword', fixedTarget })
    expect(submitButton.text()).toBe('Verify account')
    await wrapper.get('input[type="password"]').setValue('sample')
    const username = wrapper.find('input[autocomplete="username"]')
    expect(username.exists()).toBe(!fixedTarget)
    if (!fixedTarget) {
      expect(submitButton.attributes('disabled')).toBeDefined()
      await username.setValue('alice')
    }
    await submit()
    expect(wrapper.emitted('submit')).toStrictEqual([
      [{ action: 'proveWithPassword', password: 'sample', ...(fixedTarget ? {} : { username: 'alice' }) }]
    ])
    await wrapper.setProps({ busy: true })
    expect(submitButton.text()).toBe('Verifying account…')
  })

  it('links localized validation feedback to the inputs and preserves their accessible names', async () => {
    vi.useFakeTimers()
    const { wrapper, submitButton, i18n } = mountSection()
    const username = wrapper.get('input[autocomplete="username"]')
    const password = wrapper.get('input[autocomplete="current-password"]')
    expect(username.attributes('aria-label')).toBe('Username')
    expect(username.attributes('autocapitalize')).toBe('none')
    expect(password.attributes('aria-label')).toBe('Password')
    expect(submitButton.attributes('disabled')).toBeDefined()

    await username.trigger('blur')
    await password.trigger('blur')
    await vi.advanceTimersByTimeAsync(300)
    expect(username.attributes('aria-invalid')).toBe('true')
    expect(password.attributes('aria-invalid')).toBe('true')
    expect(wrapper.get(`#${username.attributes('aria-describedby')}`).text()).toBe('Please enter a username.')
    expect(wrapper.get(`#${password.attributes('aria-describedby')}`).text()).toBe('Please enter a password.')

    await username.setValue('a lice')
    await vi.advanceTimersByTimeAsync(300)
    expect(wrapper.text()).toContain('Usernames cannot contain spaces.')
    i18n.setLang('zh')
    await flushPromises()
    expect(username.attributes('aria-label')).toBe('用户名')
    expect(password.attributes('aria-label')).toBe('密码')
    expect(wrapper.text()).toContain('用户名不能包含空格。')
    expect(wrapper.text()).toContain('请输入密码。')
    await password.setValue('password')
    expect(submitButton.attributes('disabled')).toBeDefined()
  })

  it('accepts exactly 128 UTF-8 bytes and clears and hides only the submitted password', async () => {
    vi.useFakeTimers()
    const { wrapper, submitButton, submit } = mountSection()
    const username = wrapper.get<HTMLInputElement>('input[autocomplete="username"]')
    const password = wrapper.get<HTMLInputElement>('input[autocomplete="current-password"]')
    const toggle = wrapper.get('button[title="Show password"]')
    await username.setValue('alice')
    const value = ' ' + '密'.repeat(42) + ' '
    await password.setValue(value + 'a')
    expect(submitButton.attributes('disabled')).toBeDefined()
    await submit()
    expect(wrapper.emitted('submit')).toBeUndefined()
    expect(wrapper.text()).toContain('This password is too long.')

    await password.setValue(value)
    await toggle.trigger('click')
    expect(password.attributes('type')).toBe('text')
    expect(toggle.attributes('title')).toBe('Hide password')
    expect(toggle.attributes('aria-label')).toBe('Hide password')
    expect(submitButton.attributes('disabled')).toBeUndefined()
    await password.trigger('blur')
    await submit()
    expect(wrapper.emitted('submit')).toEqual([[{ action: 'signInWithPassword', username: 'alice', password: value }]])
    expect(username.element.value).toBe('alice')
    expect(password.element.value).toBe('')
    expect(password.attributes('type')).toBe('password')
    expect(toggle.attributes('title')).toBe('Show password')
    expect(submitButton.attributes('disabled')).toBeDefined()
    await vi.advanceTimersByTimeAsync(300)
    expect(password.attributes('aria-invalid')).toBeUndefined()
    await password.trigger('focus')
    await password.trigger('blur')
    await vi.advanceTimersByTimeAsync(300)
    expect(wrapper.text()).toContain('Please enter a password.')
  })
})
