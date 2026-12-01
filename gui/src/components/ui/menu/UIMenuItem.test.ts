import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { dropdownCtrlKey } from '../UIDropdown.vue'
import { ctxKey } from './UIMenu.vue'
import UIMenuItem from './UIMenuItem.vue'

function mountMenuItem(
  props: { as?: 'button' | 'a'; href?: string; closeOnClick?: boolean; disabled?: boolean } = {},
  groupDisabled = false
) {
  const setVisible = vi.fn()
  const wrapper = mount(UIMenuItem, {
    props,
    global: {
      provide: {
        [ctxKey as symbol]: { disabled: groupDisabled, inGroup: groupDisabled },
        [dropdownCtrlKey as symbol]: { setVisible }
      }
    }
  })
  return { wrapper, setVisible }
}

describe('UIMenuItem', () => {
  it('exposes the link destination only while enabled', async () => {
    const href = '/project/alice/orbit'
    const { wrapper } = mountMenuItem({ as: 'a', href })
    expect(wrapper.get('a').attributes('href')).toBe(href)
    await wrapper.setProps({ disabled: true })
    expect(wrapper.get('a').attributes('href')).toBeUndefined()
    wrapper.unmount()
  })

  it('disables the native button when its menu group is disabled', () => {
    const { wrapper } = mountMenuItem({ as: 'button' }, true)
    expect(wrapper.get('button').element.disabled).toBe(true)
    expect(wrapper.get('button').element.type).toBe('button')
    wrapper.unmount()
  })

  it('closes the dropdown and emits click by default', async () => {
    const { wrapper, setVisible } = mountMenuItem()
    await wrapper.trigger('click')
    expect(setVisible).toHaveBeenCalledExactlyOnceWith(false)
    expect(wrapper.emitted('click')).toHaveLength(1)
    wrapper.unmount()
  })

  it('emits click without closing when closeOnClick is false', async () => {
    const { wrapper, setVisible } = mountMenuItem({ closeOnClick: false })
    await wrapper.trigger('click')
    expect(setVisible).not.toHaveBeenCalled()
    expect(wrapper.emitted('click')).toHaveLength(1)
    wrapper.unmount()
  })

  it.each([true, false])('does not close or emit click when disabled and closeOnClick is %s', async (closeOnClick) => {
    const { wrapper, setVisible } = mountMenuItem({ disabled: true, closeOnClick })
    await wrapper.trigger('click')
    expect(setVisible).not.toHaveBeenCalled()
    expect(wrapper.emitted('click')).toBeUndefined()
    wrapper.unmount()
  })
})
