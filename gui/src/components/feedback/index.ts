import {
  defineAsyncComponent,
  provide,
  inject,
  shallowRef,
  onScopeDispose,
  type InjectionKey,
  type ShallowRef
} from 'vue'
import { useRoute } from 'vue-router'
import { withTimeout } from '@/utils/disposable'
import { capture } from '@/utils/exception'
import { useI18n } from '@/utils/i18n'
import { useModal } from '@/components/ui'
import { fitContextSize, type FeedbackContext, type FeedbackContextCollector, type FeedbackSource } from './context'
import { saveProjectSnapshot } from './project-snapshot'
import type { FeedbackDraft } from './FeedbackModal.vue'

const projectSnapshotTimeout = 30_000 // ms

const loadFeedbackModal = () => import('./FeedbackModal.vue')
// Load on demand: Copilot in the initial bundle opens it, and it depends on the editor modules
const FeedbackModal = defineAsyncComponent(loadFeedbackModal)

const key: InjectionKey<ShallowRef<FeedbackContextCollector | null>> = Symbol('feedback')

export function provideFeedback() {
  provide(key, shallowRef<FeedbackContextCollector | null>(null))
}

/** Registers the editor context collector for feedback until the calling scope is disposed. */
export function useRegisterFeedbackContextCollector(collector: FeedbackContextCollector) {
  const collectorRef = useFeedbackContextCollector()
  if (collectorRef == null) return
  collectorRef.value = collector
  onScopeDispose(() => {
    if (collectorRef.value === collector) collectorRef.value = null
  })
}

export function useFeedbackContextCollector() {
  return inject(key, null)
}

export function useSendFeedback() {
  const route = useRoute()
  const i18n = useI18n()
  const collectorRef = useFeedbackContextCollector()
  const invokeFeedbackModal = useModal(FeedbackModal)
  /**
   * Open the Feedback form. It settles when the form closes, so entries that stay clickable
   * above the modal mask, such as those in Copilot, can stay disabled until then.
   */
  return async function sendFeedback(source: FeedbackSource, draft: FeedbackDraft | null = null) {
    // Start collecting before loading the form. The user may navigate away before submitting.
    const page = { path: route.fullPath, language: i18n.lang.value }
    const input = collectorRef?.value?.collect().catch(capture)

    // Only upload on submission with sharing enabled. A retry may have a different size budget.
    async function prepareContext(maxSize: number): Promise<FeedbackContext> {
      const { files, ...details } = (await input) ?? {}
      const context: FeedbackContext = { source, page, ...details }
      if (files != null) {
        const url = await withTimeout(projectSnapshotTimeout, (signal) => saveProjectSnapshot(files, signal)).catch(
          capture
        )
        if (url != null) context.projectSnapshotUrl = url
      }
      fitContextSize(context, maxSize)
      return context
    }

    // Load first: a modal whose component fails to load never settles, which would leave its entry disabled.
    await loadFeedbackModal()
    return invokeFeedbackModal({ prepareContext, draft })
  }
}
