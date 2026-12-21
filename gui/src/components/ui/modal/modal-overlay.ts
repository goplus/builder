/**
 * Behavior shared by modal overlays (UIModalDialog and UIModalDrawer).
 */
import { nextTick, toValue, watch, type Ref, type WatchSource } from 'vue'
import { getCleanupSignal } from '@/utils/disposable'

const focusableSelector = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[contenteditable="true"]',
  '[tabindex]:not([tabindex="-1"])'
].join(',')

function getFirstFocusableElement(container: HTMLElement) {
  return Array.from(container.querySelectorAll<HTMLElement>(focusableSelector)).find((element) => {
    if (element.hidden || element.getAttribute('aria-hidden') === 'true') return false
    return element.tabIndex >= 0
  })
}

/** Apply the modal overlay fallback after descendant input autofocus has run. */
export function useModalOverlayAutoFocus(
  surfaceRef: Ref<HTMLElement | undefined>,
  ready: WatchSource<boolean>,
  shouldFocus: WatchSource<boolean>
) {
  watch(
    [ready, surfaceRef],
    async ([isReady, surface], _, onCleanup) => {
      if (!isReady || surface == null) return

      const signal = getCleanupSignal(onCleanup)
      // Descendant inputs also focus in post-flush watchers; let them finish before deciding on fallback focus.
      await nextTick()
      if (signal.aborted || !toValue(shouldFocus) || surface.contains(document.activeElement)) return
      const focusTarget = getFirstFocusableElement(surface)
      if (focusTarget != null) focusTarget.focus()
    },
    { flush: 'post' }
  )
}

/** Call `close` on Escape while the modal overlay is the topmost layer. */
export function useModalOverlayEscape(
  surfaceRef: Ref<HTMLElement | undefined>,
  isTopmost: Ref<boolean>,
  close: () => void
) {
  watch(
    [isTopmost, surfaceRef],
    ([topmost, surface], _, onCleanup) => {
      if (!topmost || surface == null) return

      const signal = getCleanupSignal(onCleanup)

      const handleKeydown = (e: KeyboardEvent) => {
        if (e.key !== 'Escape') return
        if (!isEscTargetWithinModalOverlay(surface, e.target)) return
        close()
      }

      document.addEventListener('keydown', handleKeydown, { signal })
    },
    { immediate: true }
  )
}

function isEscTargetWithinModalOverlay(surface: HTMLElement, target: EventTarget | null) {
  // Non-focusable DOM elements cannot trigger keydown events, so the target is either the
  // body or a focusable DOM element. If the target is the body, the modal overlay should close.
  if (target === document.body) return true
  if (!(target instanceof Element)) return true
  return surface.contains(target)
}
