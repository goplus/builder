import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createI18n } from '@/utils/i18n'

import PasswordSection from './PasswordSection.vue'

describe('PasswordSection', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('disables submission and counts down until retry is allowed', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-07-14T00:00:00Z'))
    const wrapper = mount(PasswordSection, {
      props: {
        isSubmitting: false,
        retryAfter: Date.now() + 61_000
      },
      global: {
        plugins: [createI18n({ lang: 'en' })]
      }
    })
    const submitButton = wrapper.get('button[type="submit"]')

    expect(submitButton.attributes('disabled')).toBeDefined()
    expect(submitButton.text()).toBe('Try again in 01:01')
    expect(wrapper.get('input[type="text"]').attributes('disabled')).toBeUndefined()
    expect(wrapper.get('input[type="password"]').attributes('disabled')).toBeUndefined()

    await wrapper.get('input[type="text"]').setValue('alice')
    await wrapper.get('input[type="password"]').setValue('password')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.emitted('submit')).toBeUndefined()

    await vi.advanceTimersByTimeAsync(1000)
    expect(submitButton.text()).toBe('Try again in 01:00')

    await vi.advanceTimersByTimeAsync(60_000)
    expect(submitButton.attributes('disabled')).toBeUndefined()
    expect(submitButton.text()).toBe('Sign in')

    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.emitted('submit')).toEqual([[{ username: 'alice', password: 'password' }]])

    wrapper.unmount()
  })

  it('does not submit while a request is in progress', async () => {
    const wrapper = mount(PasswordSection, {
      props: {
        isSubmitting: true,
        retryAfter: null
      },
      global: {
        plugins: [createI18n({ lang: 'en' })]
      }
    })

    await wrapper.get('input[type="text"]').setValue('alice')
    await wrapper.get('input[type="password"]').setValue('password')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.emitted('submit')).toBeUndefined()

    await wrapper.setProps({ isSubmitting: false })
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.emitted('submit')).toEqual([[{ username: 'alice', password: 'password' }]])

    wrapper.unmount()
  })

  it('asks for just the password when verifying a known account', async () => {
    const i18n = createI18n({ lang: 'zh' })
    const wrapper = mount(PasswordSection, {
      props: { verify: true, targetUsername: 'alice', isSubmitting: false, retryAfter: null },
      global: { plugins: [i18n] }
    })
    expect(wrapper.findAll('input')).toHaveLength(1)
    expect(wrapper.text()).toContain('@alice')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.emitted('submit')).toBeUndefined()
    expect(wrapper.text()).toContain('请输入密码')
    i18n.setLang('en')
    await flushPromises()
    expect(wrapper.text()).toContain('Enter your password')
    await wrapper.get('input').setValue('password')
    await wrapper.get('button[aria-label="Show password"]').trigger('click')
    expect(wrapper.get('input').attributes('type')).toBe('text')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.emitted('submit')).toEqual([[{ username: 'alice', password: 'password' }]])
    wrapper.unmount()
  })
})
