import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'

import AccountProfile from './AccountProfile.vue'

enableAutoUnmount(afterEach)

function mountProfile(suggestedName: string | null, avatarUrl: string | null = null) {
  const wrapper = mount(AccountProfile, {
    props: {
      en: false,
      provider: 'GitHub',
      icon: '',
      suggestedUsername: 'Ada_1',
      suggestedName,
      avatarUrl,
      usernameTaken: (username) => username === 'taken'
    }
  })
  const name = wrapper.get<HTMLInputElement>('input[type="text"]')
  async function editUsername() {
    await wrapper.get('[aria-label="修改用户名"]').trigger('click')
    return wrapper.findAll<HTMLInputElement>('input[type="text"]')[1]
  }
  async function submit() {
    await wrapper.get('form').trigger('submit')
    await flushPromises()
  }
  return { wrapper, editUsername, name, submit }
}

describe('AccountProfile', () => {
  it('accepts a Chinese display name without making the child edit the username', async () => {
    const { wrapper, name, submit } = mountProfile('Rowan')
    expect(wrapper.findAll('input[type="text"]')).toHaveLength(1)
    expect(wrapper.text()).toContain('@Ada_1')
    await name.setValue('小熊猫')
    await submit()
    expect(wrapper.emitted('create')).toEqual([['Ada_1', '小熊猫', false]])
  })

  it('uses the suggested name, and a default picture when no provider picture is available', async () => {
    const { wrapper, editUsername, name, submit } = mountProfile('艾达')
    const username = await editUsername()
    expect(username.element.value).toBe('Ada_1')
    expect(name.element.value).toBe('艾达')
    expect(wrapper.find('[role="radiogroup"]').exists()).toBe(false)
    await username.setValue(' Ada-2 ')
    await submit()
    expect(wrapper.emitted('create')).toEqual([['Ada-2', '艾达', false]])
  })

  it.each([null, '  ', 'a'.repeat(101)])(
    'follows username until the first name edit (suggestion: %s)',
    async (suggestion) => {
      const { editUsername, name } = mountProfile(suggestion)
      const username = await editUsername()
      expect(name.element.value).toBe('Ada_1')
      await username.setValue('Ada_2')
      expect(name.element.value).toBe('Ada_2')
      await name.setValue('')
      await username.setValue('Ada_3')
      expect(name.element.value).toBe('')
    }
  )

  it('checks the username format, limits both fields and requires a display name', async () => {
    const { wrapper, editUsername, name, submit } = mountProfile(null)
    const username = await editUsername()
    expect(username.element.maxLength).toBe(100)
    expect(name.element.maxLength).toBe(100)
    await username.setValue('bad name')
    await name.setValue(' ')
    await submit()
    expect(username.attributes('aria-invalid')).toBe('true')
    expect(name.attributes('aria-invalid')).toBe('true')
    await username.setValue('a'.repeat(101))
    await name.setValue('字'.repeat(101))
    await submit()
    expect(wrapper.emitted('create')).toBeUndefined()
    await username.setValue('a'.repeat(100))
    await name.setValue('字'.repeat(100))
    await submit()
    expect(wrapper.emitted('create')).toEqual([['a'.repeat(100), '字'.repeat(100), false]])
  })

  it('keeps the edited name and chosen picture across a conflict and a language change', async () => {
    const { wrapper, editUsername, name, submit } = mountProfile(null, '/account/avatar')
    const username = await editUsername()
    await wrapper.get('[role="radiogroup"] img').trigger('load')
    await name.setValue('  Ada Lovelace  ')
    await username.setValue('TAKEN')
    await submit()
    expect(wrapper.emitted('create')).toBeUndefined()
    expect(wrapper.text()).toContain('用户名已被占用')
    await wrapper.setProps({ en: true })
    await flushPromises()
    expect(wrapper.text()).toContain('This username is taken')
    expect(username.element.value).toBe('TAKEN')
    expect(name.element.value).toBe('  Ada Lovelace  ')
    await username.setValue('Ada_3')
    await submit()
    expect(wrapper.emitted('create')).toEqual([['Ada_3', 'Ada Lovelace', true]])
  })

  it('lets the user choose the default picture without waiting for a slow preview', async () => {
    const { wrapper, submit } = mountProfile('Ada', '/account/avatar')
    await wrapper.get('input[value="default"]').setValue()
    await submit()
    expect(wrapper.emitted('create')).toEqual([['Ada_1', 'Ada', false]])
  })

  it('requires a successful preview for each provider picture, falling back on error', async () => {
    const { wrapper, submit } = mountProfile('Ada', '/account/avatar')
    await wrapper.get('[role="radiogroup"] img').trigger('load')
    await wrapper.setProps({ avatarUrl: '/account/other-avatar' })
    const preview = wrapper.get('[role="radiogroup"] img')
    expect(wrapper.get('button[type="submit"]').attributes('disabled')).toBeDefined()
    await submit()
    expect(wrapper.emitted('create')).toBeUndefined()
    await preview.trigger('error')
    expect(wrapper.get('[role="status"]').text()).toContain('默认头像')
    await submit()
    expect(wrapper.emitted('create')).toEqual([['Ada_1', 'Ada', false]])
  })

  it('retries the avatar preview and lets the user select the provider picture', async () => {
    const { wrapper, submit } = mountProfile('Ada', '/account/avatar')
    await wrapper.get('[role="radiogroup"] img').trigger('error')
    await wrapper.get('button[type="button"]').trigger('click')
    await wrapper.get('[role="radiogroup"] img').trigger('load')
    expect(wrapper.get<HTMLInputElement>('input[value="default"]').element.checked).toBe(true)
    await wrapper.get('input[value="provider"]').setValue()
    await submit()
    expect(wrapper.emitted('create')).toEqual([['Ada_1', 'Ada', true]])
  })

  it('never requests a third-party avatar directly', async () => {
    const { wrapper, submit } = mountProfile('Ada', '//avatars.example.com/avatar')
    expect(wrapper.find('img[src*="avatars.example.com"]').exists()).toBe(false)
    await submit()
    expect(wrapper.emitted('create')).toEqual([['Ada_1', 'Ada', false]])
  })
})
