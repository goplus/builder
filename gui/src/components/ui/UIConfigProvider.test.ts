import { enableAutoUnmount, mount } from '@vue/test-utils'
import { defineComponent, h, nextTick, ref, Teleport } from 'vue'
import { afterEach, expect, it } from 'vitest'
import UIConfigProvider from './UIConfigProvider.vue'
import { UIMessageProvider, useMessage } from './message'
import { UIModalDialog, UIModalDrawer, UIModalProvider } from './modal'
import {
  isInOverlay,
  provideOverlayContainer,
  providePopupContainer,
  useOverlayContainer,
  usePopupContainer
} from './utils'

enableAutoUnmount(afterEach)

it('keeps messages and modals in the provided container', async () => {
  const target = ref<HTMLElement>()
  const Content = defineComponent({
    setup() {
      useMessage().info('Saved')
      return () => [h(UIModalDrawer, { visible: true, title: 'Details' }), h(UIModalDialog, { visible: true })]
    }
  })
  const Host = defineComponent({
    setup() {
      provideOverlayContainer(target)
      return () => [
        h('div', { ref: target }),
        h(UIMessageProvider, null, () => h(UIModalProvider, null, () => h(Content)))
      ]
    }
  })
  mount(UIConfigProvider, {
    slots: { default: Host },
    global: { directives: { radar: () => null } }
  })
  await nextTick()
  await nextTick()
  const surfaces = target.value!.querySelectorAll('[role="dialog"]')
  expect(surfaces).toHaveLength(2)
  for (const surface of surfaces) expect(isInOverlay(surface)).toBe(true)
  const message = target.value!.querySelector('[aria-live="polite"] > div')
  expect(message?.textContent).toContain('Saved')
  expect(isInOverlay(message)).toBe(false)
})

it('uses the nearest popup or overlay provider for popups', () => {
  const outer = ref(document.createElement('div'))
  const local = ref(document.createElement('div'))
  const inner = ref(document.createElement('div'))
  const Content = defineComponent({
    setup() {
      expect(useOverlayContainer().value).toBe(inner.value)
      expect(usePopupContainer().value).toBe(inner.value)
      return () => null
    }
  })
  const Inner = defineComponent({
    setup() {
      expect(useOverlayContainer().value).toBe(outer.value)
      expect(usePopupContainer().value).toBe(local.value)
      provideOverlayContainer(inner)
      return () => h(Content)
    }
  })
  const LocalPopup = defineComponent({
    setup() {
      providePopupContainer(local)
      return () => h(Inner)
    }
  })
  mount(
    defineComponent({
      setup() {
        provideOverlayContainer(outer)
        return () => h(LocalPopup)
      }
    })
  )
})

it('redirects nested overlay and popup containers during fullscreen and restores them on exit', async () => {
  const host = ref<HTMLElement>()
  const popup = ref<HTMLElement>()
  const preview = ref<HTMLElement>()
  const Content = defineComponent({
    setup() {
      const target = usePopupContainer()
      return () => target.value && h(Teleport, { to: target.value }, 'Tooltip')
    }
  })
  const PopupHost = defineComponent({
    setup() {
      providePopupContainer(popup)
      return () => h('div', { ref: popup }, [h('div', { ref: preview }), h(Content)])
    }
  })
  const Host = defineComponent({
    setup() {
      provideOverlayContainer(host)
      return () => h('div', { ref: host }, [h(PopupHost), h(UIModalDialog, { visible: true })])
    }
  })
  mount(UIConfigProvider, {
    slots: { default: Host },
    global: { directives: { radar: () => null } }
  })
  await nextTick()
  await nextTick()
  const dialog = host.value!.querySelector('[role="dialog"]')
  expect(dialog).not.toBeNull()
  expect(popup.value!.textContent).toContain('Tooltip')
  expect(preview.value!.textContent).not.toContain('Tooltip')
  const setFullscreen = async (element: Element | null) => {
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: element })
    document.dispatchEvent(new Event('fullscreenchange'))
    await nextTick()
  }
  try {
    await setFullscreen(preview.value!)
    expect(preview.value!.contains(dialog)).toBe(true)
    expect(preview.value!.textContent).toContain('Tooltip')
    await setFullscreen(null)
    expect(host.value!.contains(dialog)).toBe(true)
    expect(preview.value!.contains(dialog)).toBe(false)
    expect(popup.value!.textContent).toContain('Tooltip')
    expect(preview.value!.textContent).not.toContain('Tooltip')

    // When the popup container is already inside the fullscreen element, keep it local.
    await setFullscreen(host.value!)
    expect(popup.value!.textContent).toContain('Tooltip')
  } finally {
    Reflect.deleteProperty(document, 'fullscreenElement')
  }
})
