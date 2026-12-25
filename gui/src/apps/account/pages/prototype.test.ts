import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { h } from 'vue'
import { afterEach, describe, expect, it } from 'vitest'

import { createI18n } from '@/utils/i18n'
import UIConfigProvider from '@/components/ui/UIConfigProvider.vue'

import Prototype from './prototype.vue'

enableAutoUnmount(afterEach)

async function mountDemo() {
  const wrapper = mount(UIConfigProvider, {
    slots: { default: () => h(Prototype) },
    global: {
      plugins: [createI18n({ lang: 'zh' })],
      directives: { radar: () => null }
    }
  })
  await flushPromises()
  return wrapper
}

async function clickText(wrapper: VueWrapper, text: string) {
  const control = wrapper
    .findAll('button,a')
    .find((element) => element.text().includes(text) || element.find(`img[alt="${text}"]`).exists())
  expect(control, `Expected a control for ${text}`).toBeDefined()
  await control!.trigger('click')
  await flushPromises()
}

async function previewScreen(wrapper: VueWrapper, value: string) {
  await clickText(wrapper, 'Demo 设置')
  await wrapper.get('select').setValue(value)
  await clickText(wrapper, 'Demo 设置')
}

describe('account Demo sign-in choices', () => {
  it('opens the other providers and returns to the initial choices', async () => {
    const wrapper = await mountDemo()
    expect(wrapper.findAll('.account-form button')).toHaveLength(2)
    expect(wrapper.get('.account-form').text()).toContain('使用微信登录')
    expect(wrapper.get('.account-form').text()).toContain('使用 QQ 登录')

    await clickText(wrapper, '更多登录方式')
    expect(wrapper.get('.account-form h2').text()).toBe('其他登录方式')
    expect(wrapper.findAll('.account-form button')).toHaveLength(5)
    expect(wrapper.get('.account-form').text()).toContain('通过 Apple 登录')

    await clickText(wrapper, '返回登录首页')
    expect(wrapper.findAll('.account-form button')).toHaveLength(2)
  })

  it('returns from password entry to the other providers', async () => {
    const wrapper = await mountDemo()
    await clickText(wrapper, '更多登录方式')
    await clickText(wrapper, '使用密码登录')
    expect(wrapper.find('input[type="password"]').exists()).toBe(true)

    await clickText(wrapper, '返回其他登录方式')
    expect(wrapper.get('.account-form h2').text()).toBe('其他登录方式')
    expect(wrapper.find('input[type="password"]').exists()).toBe(false)
  })

  it.each([
    ['使用 GitHub 登录', 'GitHub'],
    ['使用 Google 登录', 'Google'],
    ['通过 Apple 登录', 'Apple'],
    ['使用 X 登录', 'X']
  ])('continues from %s to account authorization', async (button, provider) => {
    const wrapper = await mountDemo()
    await clickText(wrapper, '更多登录方式')
    await clickText(wrapper, button)
    expect(wrapper.get('[role="dialog"]').text()).toContain(`${provider} · 模拟验证结果`)

    await clickText(wrapper, '继续到账号流程')
    expect(wrapper.get('.account-form').text()).toContain('XBuilder 请求以下权限：')
  })

  it('preserves account verification through the other providers and waiting screen', async () => {
    const wrapper = await mountDemo()
    await previewScreen(wrapper, 'verify')
    await clickText(wrapper, '更多验证方式')
    expect(wrapper.get('.account-form h2').text()).toBe('其他验证方式')

    await clickText(wrapper, '使用 Google 登录')
    await clickText(wrapper, '取消本次验证')
    expect(wrapper.get('.account-form').text()).toContain('等待验证')
    expect(wrapper.get('.account-form').text()).toContain('返回其他验证方式')

    await clickText(wrapper, '刷新状态')
    await clickText(wrapper, '继续到账号流程')
    expect(wrapper.get('.account-form').text()).toContain('要绑定此登录方式吗？')
  })

  it('offers other providers while adding a login method and keeps the binding context', async () => {
    const wrapper = await mountDemo()
    await previewScreen(wrapper, 'addMethod')
    await clickText(wrapper, '更多登录方式')
    expect(wrapper.findAll('.account-methods-content button')).toHaveLength(4)
    expect(wrapper.get('.account-methods-content').text()).not.toContain('使用密码登录')

    await clickText(wrapper, '通过 Apple 登录')
    await clickText(wrapper, '取消本次验证')
    expect(wrapper.get('.account-form').text()).toContain('取消绑定')
    await clickText(wrapper, '刷新状态')
    await clickText(wrapper, '继续到账号流程')
    expect(wrapper.get('.account-methods-content').text()).toContain('已有登录方式')
  })
})
