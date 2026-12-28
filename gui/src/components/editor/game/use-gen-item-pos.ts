import { onBeforeUnmount, shallowReactive, type ComponentPublicInstance } from 'vue'
import { untilNotNull } from '@/utils/utils'
import type { GenPos } from './gen'

/**
 * Provides positions of the generation items in a list while the list is mounted.
 * Returns a function to be used as the `ref` of each item.
 */
export function useGenItemPos(register: (provider: (gen: { id: string }) => Promise<GenPos | null>) => () => void) {
  const itemRefs = shallowReactive(new Map<string, HTMLElement>())

  onBeforeUnmount(
    register(async (gen) => {
      const el = await untilNotNull(() => itemRefs.get(gen.id))
      el.scrollIntoView({ block: 'nearest' })
      const rect = el.getBoundingClientRect()
      return {
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2
      }
    })
  )

  return function setItemRef(ref: Element | ComponentPublicInstance | null, gen: { id: string }) {
    if (ref != null && '$el' in ref && ref.$el instanceof HTMLElement) itemRefs.set(gen.id, ref.$el)
    else itemRefs.delete(gen.id)
  }
}
