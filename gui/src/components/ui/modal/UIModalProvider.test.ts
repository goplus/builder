import { DOMWrapper, mount, type VueWrapper } from '@vue/test-utils'
import { defineComponent, h, inject, provide, nextTick, onUnmounted, ref } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Cancelled } from '@/utils/exception'
import UIConfigProvider from '../UIConfigProvider.vue'
import UIModalDrawer from './UIModalDrawer.vue'
import UIModalDialog from './UIModalDialog.vue'
import UIModalProvider, { useModal, useModalEvents } from './UIModalProvider.vue'

async function flushModalProvider() {
  await nextTick()
  await Promise.resolve()
  await nextTick()
}

function getByTestId(testId: string) {
  return document.body.querySelector(`[data-test-id="${testId}"]`) as HTMLElement | null
}

async function clickByTestId(testId: string) {
  const element = getByTestId(testId)
  expect(element).toBeInstanceOf(HTMLElement)
  await new DOMWrapper(element as HTMLElement).trigger('click')
}

const mountedWrappers: VueWrapper[] = []

function mountWithModalProvider(component: ReturnType<typeof defineComponent>) {
  const wrapper = mount(UIConfigProvider, {
    slots: { default: component },
    attachTo: document.body,
    global: { directives: { radar: () => null } }
  })
  mountedWrappers.push(wrapper)
  return wrapper
}

afterEach(() => {
  for (const wrapper of mountedWrappers.splice(0)) {
    wrapper.unmount()
  }
  vi.useRealTimers()
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

const ProgrammaticModal = defineComponent({
  name: 'ProgrammaticModalTestDouble',
  props: {
    visible: {
      type: Boolean,
      required: true
    },
    label: {
      type: String,
      required: true
    }
  },
  emits: {
    resolved: (_resolved: string) => true,
    cancelled: (_reason?: unknown) => true
  },
  setup(props, { emit }) {
    return () =>
      h(
        UIModalDialog,
        {
          visible: props.visible,
          'data-test-id': props.label,
          'onUpdate:visible': () => emit('cancelled', props.label)
        },
        {
          default: () => [
            h(
              'button',
              { 'data-test-id': `${props.label}-resolve`, onClick: () => emit('resolved', props.label) },
              'Resolve'
            ),
            h(
              'button',
              { 'data-test-id': `${props.label}-cancel`, onClick: () => emit('cancelled', props.label) },
              'Cancel'
            )
          ]
        }
      )
  }
})

function mountCancellableModal() {
  let openModal!: (props: { label: string }, options?: { signal?: AbortSignal }) => Promise<unknown>
  const Consumer = defineComponent({
    setup() {
      openModal = useModal(ProgrammaticModal as any)
      return () => h('div', { 'data-test-id': 'preview' })
    }
  })
  mountWithModalProvider(
    defineComponent({
      setup() {
        return () => h(UIModalProvider, null, { default: () => h(Consumer) })
      }
    })
  )
  return (signal: AbortSignal) => openModal({ label: 'cancellable' }, { signal })
}

describe('UIModalProvider', () => {
  it('renders in the nearest scope, shares events and cancels only the unmounted scope', async () => {
    const key = Symbol('owner')
    const active = ref(true)
    const events: string[] = []
    const Modal = defineComponent({
      props: { visible: { type: Boolean, required: true } },
      emits: { resolved: (_value: string) => true, cancelled: () => true },
      setup(_, { emit }) {
        const owner = inject<string>(key)
        return () => h('button', { 'data-test-id': owner, onClick: () => emit('resolved', 'ok') })
      }
    })
    let openInner!: () => Promise<unknown>
    let openOuter!: () => Promise<unknown>
    const Caller = defineComponent({
      setup() {
        const open = useModal(Modal)
        openInner = () => open({})
        return () => null
      }
    })
    const Outer = defineComponent({
      setup() {
        const open = useModal(Modal)
        openOuter = () => open({})
        const emitter = useModalEvents()
        for (const name of ['open', 'resolved', 'cancelled'] as const) {
          emitter.on(name, () => events.push(name))
        }
        provide(key, 'inner')
        return () => (active.value ? h(UIModalProvider, null, { default: () => h(Caller) }) : null)
      }
    })
    mountWithModalProvider(
      defineComponent({
        setup() {
          provide(key, 'outer')
          return () => h(UIModalProvider, null, { default: () => h(Outer) })
        }
      })
    )
    const outer = openOuter()
    const inner = openInner()
    await flushModalProvider()
    expect(getByTestId('inner')).not.toBeNull()
    const cancelled = expect(inner).rejects.toBeInstanceOf(Cancelled)
    active.value = false
    await cancelled
    await expect(openInner()).rejects.toBeInstanceOf(Cancelled)
    await clickByTestId('outer')
    await outer
    expect(events).toEqual(['open', 'open', 'cancelled', 'resolved'])
  })

  it('rejects a modal opened after the owner has been disposed', async () => {
    const open = mountCancellableModal()
    const ctrl = new AbortController()
    ctrl.abort()
    await expect(open(ctrl.signal)).rejects.toBeInstanceOf(Cancelled)
    await flushModalProvider()
    expect(getByTestId('cancellable')).toBeNull()
  })

  it('renders a declarative drawer inside an already fullscreen preview', async () => {
    const visible = ref(false)
    const wrapper = mountWithModalProvider(
      defineComponent({
        setup() {
          return () =>
            h(UIModalProvider, null, {
              default: () => [
                h('div', { 'data-test-id': 'preview' }),
                h(UIModalDrawer, { visible: visible.value, title: 'Details' })
              ]
            })
        }
      })
    )
    const preview = wrapper.get('[data-test-id="preview"]').element
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: preview })
    try {
      document.dispatchEvent(new Event('fullscreenchange'))
      visible.value = true
      await flushModalProvider()
      expect(preview.querySelector('[role="dialog"]')?.textContent).toContain('Details')
    } finally {
      Reflect.deleteProperty(document, 'fullscreenElement')
    }
  })

  it('keeps an open modal usable across native fullscreen transitions', async () => {
    let active: Element | null = null
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => active })
    try {
      const result = mountCancellableModal()(new AbortController().signal)
      await flushModalProvider()
      const preview = getByTestId('preview')!
      const dialog = getByTestId('cancellable')
      expect(document.activeElement).toBe(getByTestId('cancellable-resolve'))
      expect(preview.contains(dialog)).toBe(false)
      active = preview
      document.dispatchEvent(new Event('fullscreenchange'))
      await flushModalProvider()
      expect(preview.contains(dialog)).toBe(true)
      active = null
      document.dispatchEvent(new Event('fullscreenchange'))
      await flushModalProvider()
      expect(preview.contains(dialog)).toBe(false)
      await clickByTestId('cancellable-resolve')
      await expect(result).resolves.toBe('cancellable')
    } finally {
      Reflect.deleteProperty(document, 'fullscreenElement')
    }
  })

  it.each([false, true])('cancels before or after becoming visible (visible: %s)', async (visible) => {
    vi.useFakeTimers()
    const open = mountCancellableModal()
    const controller = new AbortController()
    const result = open(controller.signal)
    const cancelled = expect(result).rejects.toBeInstanceOf(Cancelled)
    if (visible) await flushModalProvider()
    controller.abort()
    await cancelled
    await flushModalProvider()
    expect(getByTestId('cancellable')).toBeNull()
    await vi.advanceTimersByTimeAsync(300)
    expect(getByTestId('cancellable')).toBeNull()
  })

  it('cancels pending modals and removes abort listeners when the provider unmounts', async () => {
    vi.useFakeTimers()
    const open = mountCancellableModal()
    const controller = new AbortController()
    const removeListener = vi.spyOn(controller.signal, 'removeEventListener')
    const result = open(controller.signal)
    const cancelled = expect(result).rejects.toBeInstanceOf(Cancelled)
    await flushModalProvider()
    mountedWrappers.pop()!.unmount()
    await cancelled
    expect(removeListener).toHaveBeenCalledWith('abort', expect.any(Function))
    await vi.advanceTimersByTimeAsync(300)
  })

  it('removes the abort listener after resolving normally', async () => {
    vi.useFakeTimers()
    const open = mountCancellableModal()
    const controller = new AbortController()
    const removeListener = vi.spyOn(controller.signal, 'removeEventListener')
    const result = open(controller.signal)
    await flushModalProvider()
    await clickByTestId('cancellable-resolve')
    await expect(result).resolves.toBe('cancellable')
    expect(removeListener).toHaveBeenCalledWith('abort', expect.any(Function))
    controller.abort()
    await expect(result).resolves.toBe('cancellable')
  })

  it('opens modals programmatically, resolves results, and emits lifecycle events', async () => {
    vi.useFakeTimers()

    let openModal!: (props: { label: string }) => Promise<unknown>
    const eventLog: string[] = []

    const Consumer = defineComponent({
      setup() {
        openModal = useModal(ProgrammaticModal as any)
        const events = useModalEvents()
        const offs = [
          events.on('open', () => eventLog.push('open')),
          events.on('resolved', () => eventLog.push('resolved')),
          events.on('cancelled', () => eventLog.push('cancelled'))
        ]
        onUnmounted(() => offs.forEach((off) => off()))
        return () => null
      }
    })

    mountWithModalProvider(
      defineComponent({
        setup() {
          return () => h(UIModalProvider, null, { default: () => h(Consumer) })
        }
      })
    )

    const modalPromise = openModal({ label: 'alpha' })
    await flushModalProvider()

    expect(eventLog).toEqual(['open'])
    expect(getByTestId('alpha')).toBeInstanceOf(HTMLElement)

    await clickByTestId('alpha-resolve')
    await flushModalProvider()

    await expect(modalPromise).resolves.toBe('alpha')
    expect(eventLog).toEqual(['open', 'resolved'])

    await vi.advanceTimersByTimeAsync(300)
    await flushModalProvider()
    expect(getByTestId('alpha')).toBeNull()
  })

  it('rejects cancelled modals with Cancelled and emits cancelled events', async () => {
    vi.useFakeTimers()

    let openModal!: (props: { label: string }) => Promise<unknown>
    const eventLog: string[] = []

    const Consumer = defineComponent({
      setup() {
        openModal = useModal(ProgrammaticModal as any)
        const events = useModalEvents()
        const offs = [
          events.on('open', () => eventLog.push('open')),
          events.on('resolved', () => eventLog.push('resolved')),
          events.on('cancelled', () => eventLog.push('cancelled'))
        ]
        onUnmounted(() => offs.forEach((off) => off()))
        return () => null
      }
    })

    mountWithModalProvider(
      defineComponent({
        setup() {
          return () => h(UIModalProvider, null, { default: () => h(Consumer) })
        }
      })
    )

    const modalPromise = openModal({ label: 'beta' })
    await flushModalProvider()

    await clickByTestId('beta-cancel')
    await flushModalProvider()

    await expect(modalPromise).rejects.toEqual(new Cancelled('beta'))
    expect(eventLog).toEqual(['open', 'cancelled'])

    await vi.advanceTimersByTimeAsync(300)
    await flushModalProvider()
    expect(getByTestId('beta')).toBeNull()
  })

  it.each(['programmatic', 'direct'] as const)(
    'closes only the topmost %s modal and lets the underlying modal handle the next Escape',
    async (topModalKind) => {
      vi.useFakeTimers()
      let openModal!: (props: { label: string }) => Promise<unknown>
      const directVisible = ref(false)
      const Consumer = defineComponent({
        setup() {
          openModal = useModal(ProgrammaticModal as any)
          return () =>
            directVisible.value
              ? h(UIModalDialog, {
                  visible: true,
                  'data-test-id': 'direct',
                  'onUpdate:visible': () => (directVisible.value = false)
                })
              : null
        }
      })
      const wrapper = mountWithModalProvider(
        defineComponent({
          setup() {
            return () => h(UIModalProvider, null, { default: () => h(Consumer) })
          }
        })
      )
      const alphaResult = openModal({ label: 'alpha' }).catch((error: unknown) => error)
      await flushModalProvider()

      let betaResult: Promise<unknown> | null = null
      if (topModalKind === 'programmatic') {
        betaResult = openModal({ label: 'beta' }).catch((error: unknown) => error)
      } else {
        directVisible.value = true
      }
      await flushModalProvider()
      const dialogs = wrapper.element.querySelectorAll('[role="dialog"]')
      expect(Array.from(dialogs)).toEqual([getByTestId('alpha'), getByTestId(betaResult != null ? 'beta' : 'direct')])
      if (betaResult != null) expect(document.activeElement).toBe(getByTestId('beta-resolve'))
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await flushModalProvider()

      expect(getByTestId('alpha')).toBeInstanceOf(HTMLElement)
      if (betaResult != null) {
        expect(await betaResult).toEqual(new Cancelled('beta'))
        expect(wrapper.findAllComponents(ProgrammaticModal)).toHaveLength(2)
        expect(wrapper.findAllComponents(ProgrammaticModal)[1].props('visible')).toBe(false)
      } else {
        expect(directVisible.value).toBe(false)
      }

      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await flushModalProvider()
      expect(await alphaResult).toEqual(new Cancelled('alpha'))
      await vi.advanceTimersByTimeAsync(300)
      await flushModalProvider()
      expect(wrapper.findAllComponents(ProgrammaticModal)).toHaveLength(0)
    }
  )
})
