import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { h } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createI18n } from '@/utils/i18n'
import { UIConfigProvider, UIMessageProvider } from '@/components/ui'
import AssetShareModal from './AssetShareModal.vue'
import { initialState } from './model'

vi.mock('@/stores/user', () => ({ useSignedIn: () => ({ username: null }) }))

enableAutoUnmount(afterEach)
afterEach(() => localStorage.clear())

async function open(id: string, visitor = false) {
  const wrapper = mount(UIConfigProvider, {
    slots: { default: () => h(UIMessageProvider, null, () => h(AssetShareModal, { visible: true, id, visitor })) },
    global: { plugins: [createI18n({ lang: 'en' })], directives: { radar: {} } }
  })
  await flushPromises()
  return wrapper
}

describe('asset sharing settings', () => {
  it('starts with link access and requires an explicit choice to allow discovery', async () => {
    const wrapper = await open('crab')
    expect(wrapper.get<HTMLInputElement>('input[value="link"]').element.checked).toBe(true)
    expect(wrapper.text()).toContain('The link can be forwarded')
    await wrapper.get('input[value="everyone"]').setValue(true)
    expect(wrapper.text()).toContain('It may appear in the public library')
  })

  it('never infers consent from an older listing without an audience choice', async () => {
    const state = initialState()
    localStorage.setItem('builder-asset-demo-v3', JSON.stringify({ ...state, crab: { status: 'listed', history: [] } }))
    const wrapper = await open('crab')
    expect(wrapper.get<HTMLInputElement>('input[value="link"]').element.checked).toBe(true)
    expect(wrapper.text()).toContain('Open share link')
  })

  it.each([false, true])(
    'keeps the listing decision and admin notes out of the dialog (visitor %s)',
    async (visitor) => {
      const state = initialState()
      const key = 'builder-asset-demo-v3'
      localStorage.setItem(key, JSON.stringify(state))
      const wrapper = await open('star', visitor)
      const dialog = wrapper.get('[role="dialog"]')
      const before = dialog.text()
      expect(before).toContain(visitor ? 'Add to my library' : 'Open share link')
      expect(wrapper.find('[role="radiogroup"]').exists()).toBe(!visitor)
      for (const status of ['listed', 'skipped'] as const) {
        state.star.status = status
        state.star.history = [
          { decision: status === 'listed' ? 'list' : 'delist', reason: 'Internal note', reviewer: 'alice', time: 1 }
        ]
        localStorage.setItem(key, JSON.stringify(state))
        window.dispatchEvent(new StorageEvent('storage', { key }))
        await flushPromises()
        expect(dialog.text()).toBe(before)
      }
    }
  )
})
