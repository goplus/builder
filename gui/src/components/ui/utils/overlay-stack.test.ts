import { ref } from 'vue'
import { describe, expect, it } from 'vitest'
import { UI_OVERLAY_ROOT_ATTR, createOverlayStack, findOverlayRoot } from './overlay-stack'

describe('overlay stack', () => {
  it('tracks the topmost open overlay by registration order', () => {
    const stack = createOverlayStack()
    const firstOverlay = stack.register(ref(true))
    const secondOpen = ref(false)
    const secondOverlay = stack.register(secondOpen)

    expect(stack.getTopmostOpenEntry()?.id).toBe(firstOverlay.id)
    expect(firstOverlay.isTopmost.value).toBe(true)
    expect(secondOverlay.isTopmost.value).toBe(false)
    expect(firstOverlay.rootAttrs).toEqual({ [UI_OVERLAY_ROOT_ATTR]: '' })

    secondOpen.value = true

    expect(stack.getTopmostOpenEntry()?.id).toBe(secondOverlay.id)
    expect(firstOverlay.isTopmost.value).toBe(false)
    expect(secondOverlay.isTopmost.value).toBe(true)

    secondOverlay.unregister()

    expect(stack.getTopmostOpenEntry()?.id).toBe(firstOverlay.id)
    expect(firstOverlay.isTopmost.value).toBe(true)
  })

  it('starts ids from 1 for each new stack instance', () => {
    const firstStack = createOverlayStack()
    const secondStack = createOverlayStack()

    expect(firstStack.register(ref(true)).id).toBe(1)
    expect(secondStack.register(ref(true)).id).toBe(1)
  })

  it('uses one shared root attr for all overlays in a stack', () => {
    const stack = createOverlayStack()
    const modal = stack.register(ref(true))
    const popup = stack.register(ref(true))

    expect(modal.rootAttrs).toEqual({ [UI_OVERLAY_ROOT_ATTR]: '' })
    expect(popup.rootAttrs).toEqual({ [UI_OVERLAY_ROOT_ATTR]: '' })
    expect(stack.getTopmostOpenEntry()?.id).toBe(popup.id)
    expect(modal.isTopmost.value).toBe(false)
    expect(popup.isTopmost.value).toBe(true)
  })

  it('finds overlay roots using internal overlay data attributes', () => {
    const overlayRoot = document.createElement('div')
    overlayRoot.setAttribute(UI_OVERLAY_ROOT_ATTR, '')
    const child = document.createElement('span')
    const text = document.createTextNode('nested')
    overlayRoot.appendChild(child)
    child.appendChild(text)

    expect(findOverlayRoot(child)).toBe(overlayRoot)
    expect(findOverlayRoot(text)).toBe(overlayRoot)
  })
})
