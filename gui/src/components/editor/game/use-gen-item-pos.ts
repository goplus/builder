import { onBeforeUnmount, type ComponentPublicInstance } from 'vue'
import type { GenPos } from './gen'

/**
 * Provides positions of the generation items in a list while the list is mounted.
 * Returns a function to be used as the `ref` of each item.
 */
export function useGenItemPos(
  registerProvider: (provider: (gen: { id: string }) => Promise<GenPos | null>) => () => void
) {
  const itemEls = new Map<string, HTMLElement>()

  onBeforeUnmount(
    registerProvider(async (gen) => {
      const el = itemEls.get(gen.id)
      if (el == null) return null
      el.scrollIntoView({ block: 'nearest' })
      const rect = el.getBoundingClientRect()
      return {
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2
      }
    })
  )

  return function setItemRef(ref: Element | ComponentPublicInstance | null, gen: { id: string }) {
    if (ref != null && '$el' in ref && ref.$el instanceof HTMLElement) itemEls.set(gen.id, ref.$el)
    else itemEls.delete(gen.id)
  }
}
