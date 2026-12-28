import { onBeforeUnmount, shallowReactive, type ComponentPublicInstance } from 'vue'
import { getTimeoutSignal, mergeSignals } from '@/utils/disposable'
import { untilNotNull } from '@/utils/utils'
import type { AssetType } from '@/apis/asset'
import { useGameEditorState } from './GameEditorStateProvider.vue'

const itemPosWaitTimeoutMs = 500

/**
 * Provides positions of the generation items in a list while the list is mounted.
 * Returns a function to be used as the `ref` of each item.
 */
export function useGenItemPos(type: AssetType) {
  const { genState } = useGameEditorState()
  const itemRefs = shallowReactive(new Map<string, HTMLElement>())
  const unmountController = new AbortController()
  const unregister = genState.registerGenPosProvider(type, async (gen) => {
    const [timeoutSignal, disposeTimeout] = getTimeoutSignal(itemPosWaitTimeoutMs)
    let el: HTMLElement
    try {
      el = await untilNotNull(() => itemRefs.get(gen.id), mergeSignals(unmountController.signal, timeoutSignal))
    } catch {
      return null
    } finally {
      disposeTimeout()
    }
    el.scrollIntoView({ block: 'nearest' })
    const rect = el.getBoundingClientRect()
    return {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2
    }
  })

  onBeforeUnmount(() => {
    unmountController.abort()
    unregister()
  })

  return function setItemRef(ref: Element | ComponentPublicInstance | null, gen: { id: string }) {
    if (ref != null && '$el' in ref && ref.$el instanceof HTMLElement) itemRefs.set(gen.id, ref.$el)
    else itemRefs.delete(gen.id)
  }
}
