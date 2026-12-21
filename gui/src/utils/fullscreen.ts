import { onScopeDispose, shallowRef } from 'vue'

export function useFullscreenElement() {
  const element = shallowRef(document.fullscreenElement)
  const update = () => (element.value = document.fullscreenElement)
  document.addEventListener('fullscreenchange', update)
  onScopeDispose(() => document.removeEventListener('fullscreenchange', update))
  return element
}
