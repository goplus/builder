import { computed, inject, onScopeDispose, provide, shallowReactive, type InjectionKey, type Ref } from 'vue'

export const UI_OVERLAY_ROOT_ATTR = 'data-ui-overlay-root'

/** A registered overlay keeps the same identity as it opens and closes. */
export type OverlayStackEntry = {
  id: number
  open: Readonly<Ref<boolean>>
}

/** Bind rootAttrs to the content surface so document-level handlers can identify overlay events. */
export type OverlayRegistration = OverlayStackEntry & {
  readonly rootAttrs: Record<string, string>
  readonly isTopmost: Ref<boolean>
  unregister(): void
}

export type OverlayStack = {
  entries: OverlayStackEntry[]
  register(open: Readonly<Ref<boolean>>): OverlayRegistration
  getEntry(id: number): OverlayStackEntry | null
  getTopmostOpenEntry(): OverlayStackEntry | null
}

/**
 * Track popups and modals in registration order. The last registered open entry is topmost.
 * Transient messages stay outside the stack.
 */
export function createOverlayStack(): OverlayStack {
  const entries = shallowReactive<OverlayStackEntry[]>([])
  let nextId = 1

  function getEntry(id: number) {
    return entries.find((entry) => entry.id === id) ?? null
  }

  function getTopmostOpenEntry() {
    for (let i = entries.length - 1; i >= 0; i--) {
      const entry = entries[i]
      if (entry != null && entry.open.value) return entry
    }
    return null
  }

  const topmostId = computed(() => getTopmostOpenEntry()?.id)

  function register(open: Readonly<Ref<boolean>>) {
    const entry = shallowReactive<OverlayStackEntry>({ id: nextId, open })
    nextId += 1
    entries.push(entry)

    function unregister() {
      const index = entries.findIndex((current) => current.id === entry.id)
      if (index === -1) return
      entries.splice(index, 1)
    }

    return shallowReactive<OverlayRegistration>({
      id: entry.id,
      open: entry.open,
      rootAttrs: { [UI_OVERLAY_ROOT_ATTR]: '' },
      isTopmost: computed(() => topmostId.value === entry.id),
      unregister
    })
  }

  return {
    entries,
    register,
    getEntry,
    getTopmostOpenEntry
  }
}

/**
 * Walk up from an event target/node until the nearest marked overlay root is found.
 */
export function findOverlayRoot(target: EventTarget | null) {
  let current: Node | null = target instanceof Node ? target : null
  while (current != null) {
    if (current instanceof HTMLElement && current.hasAttribute(UI_OVERLAY_ROOT_ATTR)) return current
    current = current.parentNode
  }
  return null
}

const overlayStackKey: InjectionKey<OverlayStack> = Symbol('overlay-stack')

export function provideOverlayStack(stack: OverlayStack = createOverlayStack()) {
  provide(overlayStackKey, stack)
  return stack
}

export function useOverlayStack() {
  const stack = inject(overlayStackKey)
  if (stack == null) throw new Error('Overlay stack not provided')
  return stack
}

export function useOverlayRegistration(open: Readonly<Ref<boolean>>) {
  const stack = useOverlayStack()
  const registration = stack.register(open)
  onScopeDispose(registration.unregister)
  return registration
}
