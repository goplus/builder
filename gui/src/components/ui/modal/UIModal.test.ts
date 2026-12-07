import { DOMWrapper, mount, type VueWrapper } from '@vue/test-utils'
import { defineComponent, h, nextTick, ref, type Ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  UI_LAYER_ROOT_ATTR,
  provideLayerStack,
  provideModalContainer,
  usePopupContainer,
  useProvideLastClickEvent
} from '../utils'
import UIDropdown from '../UIDropdown.vue'
import UIConfigProvider from '../UIConfigProvider.vue'
import { useConfirmDialog } from '../dialog'
import UIModal from './UIModal.vue'
import UIModalProvider from './UIModalProvider.vue'

async function flushModal() {
  await nextTick()
  await Promise.resolve()
  await nextTick()
  await Promise.resolve()
  await nextTick()
}

function getLatestElement(selector: string) {
  const elements = document.body.querySelectorAll(selector)
  return elements.item(elements.length - 1) as HTMLElement | null
}

function findVNodeByAttr(node: unknown, attr: string): { props?: Record<string, unknown> } | null {
  if (node == null) return null
  if (Array.isArray(node)) {
    for (const child of node) {
      const match = findVNodeByAttr(child, attr)
      if (match != null) return match
    }
    return null
  }

  if (typeof node !== 'object') return null

  const vnode = node as {
    props?: Record<string, unknown>
    children?: unknown
    component?: { subTree?: unknown }
  }
  if (vnode.props != null && attr in vnode.props) return vnode

  return findVNodeByAttr(vnode.children, attr) ?? findVNodeByAttr(vnode.component?.subTree, attr)
}

const mountedWrappers: VueWrapper[] = []

const ModalTestProvider = defineComponent({
  setup(_, { slots }) {
    const modalContainer = ref<HTMLElement>()
    provideModalContainer(modalContainer)
    provideLayerStack()
    useProvideLastClickEvent()
    return () => h('div', { ref: modalContainer, 'data-test-id': 'modal-container' }, slots.default?.())
  }
})

function mountWithModalProvider(component: ReturnType<typeof defineComponent>) {
  const wrapper = mount(component, {
    attachTo: document.body,
    global: {
      stubs: {
        transition: false
      },
      directives: {
        radar: () => undefined
      }
    }
  })
  mountedWrappers.push(wrapper)
  return wrapper
}

afterEach(() => {
  for (const wrapper of mountedWrappers.splice(0)) {
    wrapper.unmount()
  }
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

describe('UIModal', () => {
  describe('native fullscreen', () => {
    let fullscreenElement: Element | null = null

    beforeEach(() => {
      fullscreenElement = null
      Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => fullscreenElement })
    })

    afterEach(() => {
      Reflect.deleteProperty(document, 'fullscreenElement')
    })

    async function changeFullscreen(element: Element | null) {
      fullscreenElement = element
      document.dispatchEvent(new Event('fullscreenchange'))
      await flushModal()
    }

    function mountConfirmHarness() {
      let confirm!: ReturnType<typeof useConfirmDialog>
      const Consumer = defineComponent({
        setup() {
          confirm = useConfirmDialog()
          return () => h('div', { 'data-test-id': 'fullscreen-preview' })
        }
      })
      const wrapper = mountWithModalProvider(
        defineComponent({
          setup: () => () =>
            h(UIConfigProvider, null, {
              default: () => h(UIModalProvider, null, { default: () => h(Consumer) })
            })
        })
      )
      if (confirm == null) throw new Error('Expected confirm dialog API')
      return { wrapper, confirm, fullscreen: wrapper.get('[data-test-id="fullscreen-preview"]').element }
    }

    it('moves an open confirmation into owned fullscreen and restores its modal container on exit', async () => {
      const { confirm, fullscreen } = mountConfirmHarness()
      const result = confirm({ title: 'Error exists in code', content: 'Continue running?' })
      await flushModal()
      const surface = getLatestElement('.ui-modal-surface')!
      const mask = getLatestElement('.bg-overlay-modal')!
      const modalContainer = mask.parentElement
      expect(fullscreen.contains(surface)).toBe(false)

      await changeFullscreen(fullscreen)
      expect(mask.parentElement).toBe(fullscreen)
      expect(fullscreen.contains(surface)).toBe(true)
      expect(getLatestElement('.ui-modal-surface')).toBe(surface)

      await changeFullscreen(null)
      expect(mask.parentElement).toBe(modalContainer)
      expect(getLatestElement('.ui-modal-surface')).toBe(surface)
      await new DOMWrapper(surface).get('button:last-child').trigger('click')
      await expect(result).resolves.toBeUndefined()
    })

    it('opens a usable programmatic confirmation after fullscreen has already started', async () => {
      const { confirm, fullscreen } = mountConfirmHarness()
      await changeFullscreen(fullscreen)
      const result = confirm({ title: 'Invalid monitor configuration', content: 'Continue running?' })
      await flushModal()

      const surface = fullscreen.querySelector('.ui-modal-surface') as HTMLElement
      expect(surface).toBeInstanceOf(HTMLElement)
      expect(surface.textContent).toContain('Continue running?')
      await new DOMWrapper(surface).get('button:last-child').trigger('click')
      await expect(result).resolves.toBeUndefined()
    })

    it('keeps the modal container for a foreign UI root or fullscreen iframe', async () => {
      const { confirm, fullscreen } = mountConfirmHarness()
      const otherFullscreen = document.createElement('div')
      const iframe = document.createElement('iframe')
      fullscreen.append(iframe)
      document.body.append(otherFullscreen)
      const result = confirm({ title: 'Run project', content: 'Continue running?' })
      await flushModal()
      const surface = getLatestElement('.ui-modal-surface')!
      const mask = getLatestElement('.bg-overlay-modal')!
      const modalContainer = mask.parentElement

      for (const element of [otherFullscreen, iframe]) {
        await changeFullscreen(element)
        expect(mask.parentElement).toBe(modalContainer)
        expect(element.contains(surface)).toBe(false)
      }

      await new DOMWrapper(surface).get('button:last-child').trigger('click')
      await expect(result).resolves.toBeUndefined()
    })

    it('removes its fullscreen listener when the modal unmounts', async () => {
      const addListener = vi.spyOn(document, 'addEventListener')
      const removeListener = vi.spyOn(document, 'removeEventListener')
      const { wrapper, confirm } = mountConfirmHarness()
      const result = confirm({ title: 'Run project', content: 'Continue running?' })
      await flushModal()
      const handler = addListener.mock.calls.find(([type]) => type === 'fullscreenchange')?.[1]
      expect(handler).toBeTypeOf('function')
      await new DOMWrapper(getLatestElement('.ui-modal-surface')!).get('button:last-child').trigger('click')
      await expect(result).resolves.toBeUndefined()

      wrapper.unmount()
      expect(removeListener).toHaveBeenCalledWith('fullscreenchange', handler)
    })
  })

  describe('rendering', () => {
    it('renders a teleported modal surface with the expected accessibility and size attributes', async () => {
      let popupContainerRef: Ref<HTMLElement | undefined> | null = null
      const PopupContainerConsumer = defineComponent({
        setup() {
          popupContainerRef = usePopupContainer()
          return () => null
        }
      })

      const wrapper = mountWithModalProvider(
        defineComponent({
          setup() {
            return () =>
              h(ModalTestProvider, null, {
                default: () =>
                  h(
                    UIModal,
                    {
                      visible: true,
                      size: 'large'
                    },
                    { default: () => [h(PopupContainerConsumer), h('button', { 'data-test-id': 'inside' }, 'Inside')] }
                  )
              })
          }
        })
      )

      await flushModal()

      const modalRoot = getLatestElement(`[${UI_LAYER_ROOT_ATTR}]`) as HTMLElement
      const surface = getLatestElement('.ui-modal-surface') as HTMLElement
      expect(modalRoot).toBeTruthy()
      expect(surface).toBeTruthy()
      expect(modalRoot).toBe(surface)
      expect(surface.getAttribute('role')).toBe('dialog')
      expect(surface.getAttribute('aria-modal')).toBe('true')
      expect(surface.className).toContain('w-[960px]')
      expect(wrapper.find('[data-test-id="inside"]').exists()).toBe(true)
      if (popupContainerRef == null) throw new Error('Expected popup container ref')
      expect((popupContainerRef as Ref<HTMLElement | undefined>).value).toBe(surface)
    })
  })

  describe('attrs and interaction', () => {
    it('applies explicit class prop with tailwind merging and forwards other attrs to the modal surface', async () => {
      mountWithModalProvider(
        defineComponent({
          setup() {
            return () =>
              h(ModalTestProvider, null, {
                default: () =>
                  h(
                    UIModal,
                    {
                      visible: true,
                      class: 'external-modal-class w-[720px]',
                      style: { pointerEvents: 'auto' },
                      'data-test-id': 'external-modal-root'
                    },
                    { default: () => h('div', 'Content') }
                  )
              })
          }
        })
      )

      await flushModal()

      const modalSurface = getLatestElement('.ui-modal-surface') as HTMLElement
      const modalRoot = getLatestElement(`[${UI_LAYER_ROOT_ATTR}]`) as HTMLElement

      expect(modalSurface.dataset.testId).toBe('external-modal-root')
      expect(modalSurface.className).toContain('external-modal-class')
      expect(modalSurface.className).toContain('w-[720px]')
      expect(modalSurface.className).not.toContain('w-[640px]')
      expect(modalSurface.style.pointerEvents).toBe('auto')
      expect(modalRoot).toBe(modalSurface)
    })

    it('keeps modal root attrs on the surface while closing from the backdrop', async () => {
      const wrapper = mountWithModalProvider(
        defineComponent({
          setup() {
            return () =>
              h(ModalTestProvider, null, {
                default: () =>
                  h(
                    UIModal,
                    {
                      visible: true
                    },
                    { default: () => h('button', { 'data-test-id': 'inside' }, 'Inside') }
                  )
              })
          }
        })
      )

      await flushModal()

      const modal = wrapper.findComponent(UIModal)
      const surface = getLatestElement('.ui-modal-surface') as HTMLElement
      const backdrop = getLatestElement('.bg-overlay-modal') as HTMLElement | null
      const rootVNode = findVNodeByAttr((modal.vm as { $?: { subTree?: unknown } }).$?.subTree, UI_LAYER_ROOT_ATTR)

      expect(backdrop).toBeTruthy()

      await new DOMWrapper(surface).trigger('click')
      await flushModal()
      expect(modal.emitted('update:visible')).toBeUndefined()
      expect(getLatestElement(`[${UI_LAYER_ROOT_ATTR}]`)).toBe(surface)

      expect(rootVNode?.props).toMatchObject({
        [UI_LAYER_ROOT_ATTR]: '',
        class: expect.stringContaining('ui-modal-surface')
      })
      for (const type of ['pointerdown', 'pointerup', 'click']) {
        await new DOMWrapper(backdrop!).trigger(type)
      }
      await flushModal()
      expect(modal.emitted('update:visible')).toEqual([[false]])
    })

    it('disables Escape and mask dismissal for a blocking modal', async () => {
      const wrapper = mountWithModalProvider(
        defineComponent({
          setup: () => () =>
            h(ModalTestProvider, null, {
              default: () => h(UIModal, { visible: true, closeOnEsc: false, maskClosable: false })
            })
        })
      )
      await flushModal()
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      for (const type of ['pointerdown', 'pointerup', 'click']) {
        await new DOMWrapper(getLatestElement('.bg-overlay-modal')!).trigger(type)
      }
      await flushModal()
      expect(wrapper.findComponent(UIModal).emitted('update:visible')).toBeUndefined()
    })

    it('closes on Escape when the key event originates from inside the modal', async () => {
      const wrapper = mountWithModalProvider(
        defineComponent({
          setup() {
            return () =>
              h(ModalTestProvider, null, {
                default: () =>
                  h(
                    UIModal,
                    {
                      visible: true
                    },
                    { default: () => h('button', { 'data-test-id': 'inside' }, 'Inside') }
                  )
              })
          }
        })
      )

      await flushModal()

      const modal = wrapper.findComponent(UIModal)
      ;(getLatestElement('[data-test-id="inside"]') as HTMLElement).dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
      )
      await flushModal()

      expect(modal.emitted('update:visible')).toEqual([[false]])
    })

    it('ignores Escape when the key event originates outside the modal subtree', async () => {
      const wrapper = mountWithModalProvider(
        defineComponent({
          setup() {
            return () =>
              h(ModalTestProvider, null, {
                default: () => [
                  h(
                    UIModal,
                    {
                      visible: true
                    },
                    { default: () => h('button', { 'data-test-id': 'inside' }, 'Inside') }
                  ),
                  h('button', { 'data-test-id': 'outside' }, 'Outside')
                ]
              })
          }
        })
      )

      await flushModal()

      const modal = wrapper.findComponent(UIModal)
      ;(wrapper.get('[data-test-id="outside"]').element as HTMLElement).dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
      )
      await flushModal()

      expect(modal.emitted('update:visible')).toBeUndefined()
    })

    it('only closes the topmost modal on Escape from document.body', async () => {
      const wrapper = mountWithModalProvider(
        defineComponent({
          setup() {
            const firstVisible = ref(true)
            const secondVisible = ref(false)
            return { firstVisible, secondVisible }
          },
          render() {
            return h(ModalTestProvider, null, {
              default: () => [
                h(
                  UIModal,
                  {
                    visible: this.firstVisible,
                    'onUpdate:visible': (visible: boolean) => (this.firstVisible = visible)
                  },
                  { default: () => h('div', 'First') }
                ),
                h(
                  UIModal,
                  {
                    visible: this.secondVisible,
                    'onUpdate:visible': (visible: boolean) => (this.secondVisible = visible)
                  },
                  { default: () => h('div', 'Second') }
                )
              ]
            })
          }
        })
      )

      await flushModal()
      ;(wrapper.vm as unknown as { secondVisible: boolean }).secondVisible = true
      await flushModal()

      const [firstModal, secondModal] = wrapper.findAllComponents(UIModal)
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await flushModal()

      expect(firstModal?.emitted('update:visible')).toBeUndefined()
      expect(secondModal?.emitted('update:visible')).toEqual([[false]])

      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await flushModal()
      expect(firstModal?.emitted('update:visible')).toEqual([[false]])
      expect(secondModal?.emitted('update:visible')).toEqual([[false]])
    })

    it('closes a popup above a modal without closing the modal on the same Escape event', async () => {
      const modalVisible = ref(true)
      const popupVisible = ref(false)
      const wrapper = mountWithModalProvider(
        defineComponent({
          setup() {
            return () =>
              h(ModalTestProvider, null, {
                default: () =>
                  h(
                    UIModal,
                    {
                      visible: modalVisible.value,
                      'onUpdate:visible': (visible: boolean) => (modalVisible.value = visible)
                    },
                    {
                      default: () =>
                        h(
                          UIDropdown,
                          {
                            trigger: 'manual',
                            visible: popupVisible.value,
                            'onUpdate:visible': (visible: boolean) => (popupVisible.value = visible)
                          },
                          {
                            trigger: () => h('button', 'Popup'),
                            default: () => h('button', { 'data-test-id': 'popup-content' }, 'Content')
                          }
                        )
                    }
                  )
              })
          }
        })
      )
      await flushModal()
      popupVisible.value = true
      await flushModal()
      ;(getLatestElement('[data-test-id="popup-content"]') as HTMLElement).dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
      )
      await flushModal()
      expect(popupVisible.value).toBe(false)
      expect(modalVisible.value).toBe(true)
      expect(wrapper.findComponent(UIModal).emitted('update:visible')).toBeUndefined()

      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await flushModal()
      expect(modalVisible.value).toBe(false)
    })
  })

  describe('animation', () => {
    it('applies click-based transform origin and supports imperative overrides', async () => {
      vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) {
        return this.classList.contains('ui-modal-surface') ? 10 : 0
      })
      vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
        return this.classList.contains('ui-modal-surface') ? 20 : 0
      })

      const wrapper = mountWithModalProvider(
        defineComponent({
          setup() {
            const visible = ref(false)
            const modalRef = ref<InstanceType<typeof UIModal> | null>(null)
            return { visible, modalRef }
          },
          render() {
            return h(ModalTestProvider, null, {
              default: () =>
                h(
                  UIModal,
                  {
                    ref: 'modalRef',
                    visible: this.visible,
                    autoFocus: false,
                    'onUpdate:visible': (nextVisible: boolean) => (this.visible = nextVisible)
                  },
                  { default: () => h('div', 'Content') }
                )
            })
          }
        })
      )

      document.body.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 50, clientY: 90 }))
      ;(wrapper.vm as unknown as { visible: boolean }).visible = true
      await flushModal()

      const surface = getLatestElement('.ui-modal-surface') as HTMLElement

      expect(surface.style.transformOrigin).toBe('var(--ui-modal-transform-origin, center)')
      expect(surface.style.getPropertyValue('--ui-modal-transform-origin')).toBe('40px 70px')
      ;(wrapper.vm as unknown as { modalRef: InstanceType<typeof UIModal> | null }).modalRef?.setTransformOrigin({
        x: 80,
        y: 120
      })
      await flushModal()
      expect(surface.style.getPropertyValue('--ui-modal-transform-origin')).toBe('70px 100px')
    })
  })

  describe('focus management', () => {
    it('focuses the first focusable element when autoFocus is enabled', async () => {
      const wrapper = mountWithModalProvider(
        defineComponent({
          setup() {
            const visible = ref(false)
            return { visible }
          },
          render() {
            return h(ModalTestProvider, null, {
              default: () =>
                h(
                  UIModal,
                  {
                    visible: this.visible,
                    'onUpdate:visible': (nextVisible: boolean) => (this.visible = nextVisible)
                  },
                  {
                    default: () => [
                      h('button', { disabled: true, 'data-test-id': 'disabled' }, 'Disabled'),
                      h('div', { tabindex: -1, 'data-test-id': 'ignored' }, 'Ignored'),
                      h('button', { 'data-test-id': 'first-focusable' }, 'First focusable')
                    ]
                  }
                )
            })
          }
        })
      )

      ;(wrapper.vm as unknown as { visible: boolean }).visible = true
      await flushModal()

      const surface = getLatestElement('.ui-modal-surface') as HTMLElement
      const firstFocusable = getLatestElement('[data-test-id="first-focusable"]') as HTMLElement

      expect(surface.getAttribute('tabindex')).toBe('-1')
      expect(surface.tabIndex).toBe(-1)
      await vi.waitFor(() => expect(document.activeElement).toBe(firstFocusable))
    })
  })
})
