import { onScopeDispose, shallowRef } from 'vue'

/** Get a reactive ref to the document's fullscreen element, or `null` when no element is fullscreen. */
export function useFullscreenElement() {
  const element = shallowRef(document.fullscreenElement)
  const update = () => (element.value = document.fullscreenElement)
  document.addEventListener('fullscreenchange', update)
  onScopeDispose(() => document.removeEventListener('fullscreenchange', update))
  return element
}
