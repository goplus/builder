import { onScopeDispose } from 'vue'
import type { ActiveInteraction } from '@/apis/account/interactions'

type Waiting = Extract<ActiveInteraction, { step: 'awaitAuthentication' }>
type Marker = { digest: string; version: number; expiresAt: number }
const storageKey = 'builder-account-continuations'

export function useContinuation() {
  const lifetime = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined

  async function update(state?: Waiting, signal = lifetime.signal) {
    try {
      let marker: Marker | undefined
      if (state != null) {
        const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(state.handle))
        marker = {
          digest: btoa(String.fromCharCode(...new Uint8Array(hash))),
          version: state.version,
          expiresAt: Math.min(Date.parse(state.attemptExpiresAt), Date.parse(state.expiresAt))
        }
      }

      // A form navigation releases the lock. Keep the highest claimed version for late reads in other tabs.
      return await navigator.locks.request(storageKey, { signal }, () => {
        if (signal.aborted) return false
        const now = Date.now()
        const stored: Marker[] = JSON.parse(localStorage.getItem(storageKey) ?? '[]')
        const live = stored.filter((entry) => entry.expiresAt > now)
        let claimed = false
        if (marker != null && marker.expiresAt > now) {
          const index = live.findIndex((entry) => entry.digest === marker.digest)
          if (index === -1 || live[index].version < marker.version) {
            if (index === -1) live.push(marker)
            else live[index] = marker
            claimed = true
          }
        }
        if (claimed || live.length !== stored.length) {
          if (live.length === 0) localStorage.removeItem(storageKey)
          else localStorage.setItem(storageKey, JSON.stringify(live))
        }
        clearTimeout(timer)
        if (live.length > 0) {
          const expiry = Math.min(...live.map((entry) => entry.expiresAt))
          timer = setTimeout(() => void update(), expiry - now)
        }
        return claimed
      })
    } catch {
      // Without a reliable shared claim, leave continuation to the user.
      return false
    }
  }

  // The last page may have closed before an abandoned attempt expired.
  void update()
  onScopeDispose(() => {
    lifetime.abort()
    clearTimeout(timer)
  })
  return (state: Waiting, signal: AbortSignal) => update(state, signal)
}
