import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { h } from 'vue'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { createI18n } from '@/utils/i18n'
import UIConfigProvider from '@/components/ui/UIConfigProvider.vue'

import Prototype from './prototype.vue'

enableAutoUnmount(afterEach)
beforeEach(() => localStorage.clear())

async function mountDemo() {
  const wrapper = mount(UIConfigProvider, {
    slots: { default: () => h(Prototype) },
    global: { plugins: [createI18n({ lang: 'zh' })], directives: { radar: () => null } }
  })
  await flushPromises()
  return wrapper
}
async function click(wrapper: VueWrapper, text: string) {
  const control = wrapper
    .findAll('button,a,[role="button"]')
    .find((item) => item.text().replace('＋', '').trim() === text)
  expect(control, `Missing control: ${text}`).toBeDefined()
  await control!.trigger('click')
  await flushPromises()
}
async function preview(wrapper: VueWrapper, screen: string) {
  await click(wrapper, 'Demo 设置')
  await wrapper.get('select').setValue(screen)
  await click(wrapper, 'Demo 设置')
}
async function xatom(wrapper: VueWrapper) {
  await click(wrapper, 'Demo 设置')
  await click(wrapper, 'XAtom')
}
async function setRegion(wrapper: VueWrapper, region = '海外') {
  await click(wrapper, 'Demo 设置')
  await click(wrapper, region)
}
async function setAccount(wrapper: VueWrapper, account: string) {
  await click(wrapper, 'Demo 设置')
  await wrapper.findAll('select')[1].setValue(account)
  await click(wrapper, 'Demo 设置')
}
async function result(wrapper: VueWrapper, name = 'Jia Lin') {
  const choice = wrapper
    .get('[role="dialog"]')
    .findAll('button[aria-pressed]')
    .find((item) => item.text().includes(name))
  expect(choice).toBeDefined()
  await choice!.trigger('click')
  await click(wrapper, '继续到账号流程')
}
async function password(wrapper: VueWrapper, username: string) {
  await wrapper.findAll('input')[0].setValue(username)
  await wrapper.get('input[type="password"]').setValue('demo-password')
  await wrapper.get('form').trigger('submit')
  await flushPromises()
}
function destination(wrapper: VueWrapper, product: string) {
  expect(wrapper.text()).toContain(`Demo · ${product} 产品页面`)
  expect(wrapper.find('.account-window').exists()).toBe(false)
}
async function loginJia(wrapper: VueWrapper) {
  await click(wrapper, '使用微信登录')
  await result(wrapper)
}
async function switchTo(wrapper: VueWrapper, name: string) {
  await setRegion(wrapper)
  await click(wrapper, '切换其他账号登录')
  await click(wrapper, '使用 Google 登录')
  await result(wrapper, name)
}

describe('product login and account window', () => {
  it('switches provider regions across product and account login without losing the selected region', async () => {
    const w = await mountDemo()
    await setRegion(w)
    expect(w.findAll('.sign-in-methods-list button').map((button) => button.text())).toEqual([
      '使用 GitHub 登录',
      '使用 Google 登录',
      '通过 Apple 登录',
      '使用 X 登录',
      '使用账号密码登录'
    ])
    await click(w, '使用账号密码登录')
    await click(w, '返回登录首页')
    expect(w.findAll('.sign-in-methods-list button')).toHaveLength(5)
    await setAccount(w, 'jia')
    await click(w, '切换其他账号登录')
    expect(w.findAll('.sign-in-methods-list button')).toHaveLength(5)
    await setRegion(w, '国内')
    expect(w.get('.account-form').text()).toContain('登录其他账号')
    expect(w.findAll('.sign-in-methods-list button').map((button) => button.text())).toEqual([
      '使用微信登录',
      '使用 QQ 登录',
      '使用账号密码登录'
    ])
    await click(w, '返回登录首页')
    expect(w.get('.account-form').text()).toContain('Jia Lin')
  })
  it('defaults to domestic providers and opens account password entry in the account window', async () => {
    const w = await mountDemo()
    expect(w.findAll('.sign-in-methods-list button').map((b) => b.text())).toEqual([
      '使用微信登录',
      '使用 QQ 登录',
      '使用账号密码登录'
    ])
    expect(w.get('.account-layout h1').text()).toBe('登录')
    await click(w, '使用账号密码登录')
    expect(w.get('.account-window h1').text()).toBe('XBuilder 账号')
    expect(w.find('.illustration').exists()).toBe(false)
    await click(w, '返回登录首页')
    expect(w.findAll('.sign-in-methods-list button')).toHaveLength(3)
  })
  it.each(['使用微信登录', '使用 QQ 登录', '使用 GitHub 登录', '使用 Google 登录', '通过 Apple 登录', '使用 X 登录'])(
    '%s bypasses consent for XBuilder',
    async (button) => {
      const w = await mountDemo()
      if (!['使用微信登录', '使用 QQ 登录'].includes(button)) await setRegion(w)
      await click(w, button)
      await result(w)
      destination(w, 'XBuilder')
    }
  )
  it('preserves binding context through provider cancellation and waiting', async () => {
    const w = await mountDemo()
    await preview(w, 'verify')
    await setRegion(w)
    await click(w, '使用 Google 登录')
    await click(w, '取消本次验证')
    expect(w.get('.account-form').text()).toContain('返回验证已有账号')
    await click(w, '刷新状态')
    await result(w)
    expect(w.get('.account-form').text()).toContain('要绑定此登录方式吗？')
  })
})

describe('one-time product authorization and account switching', () => {
  it('remembers XAtom consent for the same account, including after remounting', async () => {
    const w = await mountDemo()
    await xatom(w)
    await loginJia(w)
    expect(w.get('.account-window').text()).toContain('XAtom 请求以下权限：')
    expect(w.findAll('button,a').some((control) => control.text() === '使用其他账号')).toBe(false)
    await click(w, '允许访问')
    await click(w, '再次发起登录')
    await click(w, '继续使用当前账号')
    destination(w, 'XAtom')
    w.unmount()
    const reopened = await mountDemo()
    await xatom(reopened)
    await loginJia(reopened)
    destination(reopened, 'XAtom')
  })
  it('does not remember rejected consent and preserves the central account', async () => {
    const w = await mountDemo()
    await xatom(w)
    await loginJia(w)
    await click(w, '拒绝访问')
    expect(w.text()).toContain('已拒绝本次授权')
    await click(w, '再次发起登录')
    expect(w.get('.account-form').text()).toContain('Jia Lin')
    await click(w, '继续使用当前账号')
    expect(w.get('.account-form').text()).toContain('XAtom 请求以下权限：')
  })
  it('confirms account conflicts and isolates grants by account', async () => {
    const w = await mountDemo()
    await xatom(w)
    await loginJia(w)
    await click(w, '允许访问')
    await click(w, '再次发起登录')
    await switchTo(w, 'Alex Chen')
    expect(w.get('.account-form').text()).toContain('要切换账号吗？')
    expect(w.get('.account-form').text()).toContain('刚刚通过 Google 验证的账号')
    expect(w.get('.account-form').text()).toContain('切换后将退出的账号')
    await click(w, '切换到 @alex_c')
    expect(w.get('.account-form').text()).toContain('XAtom 请求以下权限：')
    expect(w.get('.account-form').text()).toContain('Alex Chen')
    await click(w, '允许访问')
    await click(w, '再次发起登录')
    await switchTo(w, 'Jia Lin')
    await click(w, '切换到 @qq-04a48db3648af7a1')
    destination(w, 'XAtom')
    expect(w.text()).toContain('Jia Lin')
  })
  it('keeps the original session when switching is changed or cancelled', async () => {
    const w = await mountDemo()
    await setAccount(w, 'jia')
    await switchTo(w, 'Alex Chen')
    await click(w, '改用其他登录方式')
    await click(w, '返回登录首页')
    expect(w.get('.account-form').text()).toContain('Jia Lin')
    await switchTo(w, 'Alex Chen')
    await click(w, '取消登录')
    expect(w.get('.account-form').text()).toContain('Jia Lin')
    expect(w.get('.account-form').text()).not.toContain('Alex Chen')
  })
  it.each(['password', 'create', 'link'])('uses the same product authorization policy for %s', async (flow) => {
    for (const product of ['XBuilder', 'XAtom']) {
      localStorage.clear()
      const w = await mountDemo()
      if (product === 'XAtom') await xatom(w)
      if (flow === 'password') {
        await click(w, '使用账号密码登录')
        await password(w, 'qq-04a48db3648af7a1')
      } else {
        await setRegion(w)
        await click(w, '使用 Google 登录')
        await result(w, '未绑定的身份')
        if (flow === 'create') await click(w, '创建新账号')
        else {
          await click(w, '绑定到已有账号')
          await click(w, '使用 GitHub 验证')
          await result(w)
          await click(w, '绑定并登录')
        }
      }
      if (product === 'XAtom') expect(w.get('.account-form').text()).toContain('XAtom 请求以下权限：')
      else destination(w, 'XBuilder')
      w.unmount()
    }
  })
})

describe('login method management', () => {
  it('filters verification by region while retaining the full linked account list and password fallback', async () => {
    const w = await mountDemo()
    await preview(w, 'methods')
    expect(w.findAll('.login-methods-list > div')).toHaveLength(3)
    await click(w, '移除')
    await setRegion(w)
    expect(w.findAll('.sign-in-methods-list button').map((button) => button.text())).toEqual([
      '使用 GitHub 验证',
      '使用账号密码验证'
    ])
    await click(w, '取消移除')
    expect(w.findAll('.login-methods-list > div')).toHaveLength(3)
    await setAccount(w, 'alex')
    await setRegion(w, '国内')
    await click(w, '移除')
    expect(w.findAll('.sign-in-methods-list button').map((button) => button.text())).toEqual(['使用账号密码验证'])
    await click(w, '使用账号密码验证')
    await password(w, 'alex_c')
    expect(w.get('[role="dialog"]').text()).toContain('移除登录方式')
  })
  it('requires matching proof before removal and consumes the proof when cancelled', async () => {
    const w = await mountDemo()
    await preview(w, 'methods')
    await click(w, '移除')
    expect(w.get('.account-form').text()).toContain('移除前验证身份')
    expect(w.find('[role="dialog"]').exists()).toBe(false)
    expect(w.findAll('.sign-in-methods-list button')).toHaveLength(3)
    for (const name of ['Alex Chen', '未绑定的身份']) {
      await click(w, '使用微信验证')
      await result(w, name)
      expect(w.get('[role="alert"]').text()).toContain('账号不一致')
      expect(w.find('[role="dialog"]').exists()).toBe(false)
    }
    await click(w, '使用微信验证')
    await result(w)
    expect(w.get('[role="dialog"]').text()).toContain('移除登录方式')
    expect(w.get('[role="dialog"]').text()).toContain('微信')
    await click(w, '取消')
    expect(w.findAll('.login-methods-list > div')).toHaveLength(3)
    await click(w, '移除')
    expect(w.get('.account-form').text()).toContain('移除前验证身份')
    await click(w, '使用微信验证')
    await result(w)
    await click(w, '移除登录方式')
    expect(w.findAll('.login-methods-list > div')).toHaveLength(2)
  })
  it('rejects a different password account and accepts the current one', async () => {
    const w = await mountDemo()
    await preview(w, 'methods')
    await click(w, '移除')
    await click(w, '使用账号密码验证')
    await password(w, 'alex_c')
    expect(w.get('[role="alert"]').text()).toContain('请验证当前 XBuilder 账号')
    await password(w, 'qq-04a48db3648af7a1')
    expect(w.get('[role="dialog"]').text()).toContain('移除登录方式')
  })
  it('can cancel verification without changing the bindings', async () => {
    const w = await mountDemo()
    await preview(w, 'methods')
    await click(w, '移除')
    await click(w, '使用微信验证')
    await click(w, '取消本次验证')
    expect(w.get('.account-form').text()).toContain('等待验证')
    await click(w, '取消移除')
    expect(w.findAll('.login-methods-list > div')).toHaveLength(3)
  })
  it('checks ownership when adding and keeps each account’s bindings separate', async () => {
    const w = await mountDemo()
    await preview(w, 'methods')
    await click(w, '添加登录方式')
    await setRegion(w)
    expect(w.findAll('.sign-in-methods-list button')).toHaveLength(4)
    await click(w, '使用 Google 登录')
    await result(w, 'Alex Chen')
    expect(w.get('[role="alert"]').text()).toContain('已绑定到其他')
    await click(w, '使用 Google 登录')
    await result(w, '未绑定的身份')
    await click(w, '确认绑定')
    expect(w.findAll('.login-methods-list > div')).toHaveLength(4)
    await setAccount(w, 'alex')
    expect(w.findAll('.login-methods-list > div')).toHaveLength(2)
    expect(w.get('.account-methods-content').text()).toContain('Alex Chen')
  })
  it('keeps account management in Demo previews and returns to the product login home', async () => {
    const w = await mountDemo()
    await loginJia(w)
    expect(w.text()).not.toContain('管理 XBuilder 账号')
    await click(w, '再次发起登录')
    expect(w.get('.account-form').text()).not.toContain('管理 XBuilder 账号')
    await preview(w, 'methods')
    expect(w.get('.account-window h1').text()).toBe('XBuilder 账号')
    await click(w, '返回 XBuilder')
    expect(w.get('.account-layout h1').text()).toBe('登录')
    await preview(w, 'methods')
    await click(w, '退出登录')
    expect(w.findAll('.sign-in-methods-list button')).toHaveLength(3)
  })
})
