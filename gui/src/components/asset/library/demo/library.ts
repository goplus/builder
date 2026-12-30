import { onScopeDispose, shallowRef } from 'vue'
import { initialState, type Submission } from './model'

const storageKey = 'builder-asset-demo-v3'

function load() {
  const stored = localStorage.getItem(storageKey)
  return stored == null ? initialState() : (JSON.parse(stored) as Record<string, Submission>)
}

/** The creator, visitor and review console can run in separate tabs. Only mock data is stored. */
export function useDemoLibrary() {
  const state = shallowRef(load())
  function sync(event: StorageEvent) {
    if (event.key === storageKey) state.value = load()
  }
  window.addEventListener('storage', sync)
  onScopeDispose(() => window.removeEventListener('storage', sync))

  function store(id: string, change: Partial<Submission>) {
    const latest = load()
    if (latest[id].status !== state.value[id].status) {
      state.value = latest
      return false
    }
    state.value = { ...latest, [id]: { ...latest[id], ...change } }
    localStorage.setItem(storageKey, JSON.stringify(state.value))
    return true
  }
  function resetLibrary() {
    localStorage.removeItem(storageKey)
    state.value = initialState()
  }
  return { state, store, resetLibrary }
}
