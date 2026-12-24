import { defineAsyncComponent, provide, inject, watch, type InjectionKey, type WatchSource } from 'vue'
import { useRoute } from 'vue-router'
import { mergeSignals } from '@/utils/disposable'
import { Cancelled } from '@/utils/exception'
import type { GameProject } from '@/models/game/project'
import { useModal } from '@/components/ui'
import type { RuntimeOutput } from '@/components/editor/game/runtime'
import type { CodeEditor } from '@/components/xgo-code-editor'
import type { FeedbackSource } from './context'
import type { FeedbackDraft } from './FeedbackModal.vue'

const loadFeedbackModal = () => import('./FeedbackModal.vue')
// Load on demand: Copilot in the initial bundle opens it, and it depends on the editor modules
const FeedbackModal = defineAsyncComponent(loadFeedbackModal)

export interface FeedbackProvider {
  signal: AbortSignal
  collect(): { project: GameProject; outputs: readonly RuntimeOutput[]; codeEditor?: CodeEditor | null }
}

const key: InjectionKey<{ current: FeedbackProvider | null }> = Symbol('feedback')

export function provideFeedback() {
  provide(key, { current: null })
}

/** Only the page that owns the project registers a collector. Embedded editors never replace it. */
export function useRegisterFeedbackContextProvider(source: WatchSource<FeedbackProvider | null>) {
  const slot = inject(key, null)
  if (slot == null) return
  watch(
    source,
    (provider, _, onCleanup) => {
      if (provider == null) return
      const controller = new AbortController()
      const current = { ...provider, signal: mergeSignals(provider.signal, controller.signal) }
      slot.current = current
      onCleanup(() => {
        if (slot.current === current) slot.current = null
        controller.abort(new Cancelled())
      })
    },
    { immediate: true, flush: 'sync' }
  )
}

export function useSendFeedback() {
  const slot = inject(key, null)
  const route = useRoute()
  const invokeFeedbackModal = useModal(FeedbackModal)
  /**
   * Open the Feedback form. It settles when the form closes, so entries that stay clickable
   * above the modal mask, such as those in Copilot, can stay disabled until then.
   */
  return async function sendFeedback(source: FeedbackSource, draft: FeedbackDraft | null = null) {
    // Load first: a modal whose component fails to load never settles, which would leave its entry disabled.
    const provider = slot?.current ?? null
    const path = route.fullPath
    await loadFeedbackModal()
    return invokeFeedbackModal({ source, draft, provider, path }, { signal: provider?.signal })
  }
}
