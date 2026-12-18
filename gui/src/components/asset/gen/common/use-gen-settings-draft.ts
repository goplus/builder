import { computed, onScopeDispose, reactive, ref, shallowRef, watch } from 'vue'
import { Cancelled, useMessageHandle } from '@/utils/exception'
import type { LocaleMessage } from '@/utils/i18n'
import { useEnsureSignedIn } from '@/utils/user'
import type { Sprite } from '@/models/game/sprite'
import type { PhaseState } from '@/models/game/gen/common'
import type { ReferenceImageSelection } from '@/models/game/gen/reference-image'

type DraftGenTarget = {
  id: string
  sprite: Sprite | null
  versionIndex: number
  currentTaskId: string | null
  versions: readonly unknown[]
  currentVersion: { referenceImageSelection: ReferenceImageSelection } | null
  referenceImageSelection: ReferenceImageSelection
  enrichState: PhaseState<unknown>
  finishState: PhaseState<unknown>
  result: unknown
}

/**
 * Manages local uncommitted form draft state for costume/animation settings inputs.
 * Keeps edits outside History-managed models until generation is submitted, while syncing
 * when the target generation or active version changes.
 */
export function useGenSettingsDraft<G extends DraftGenTarget, D extends { description: string }>(options: {
  gen: () => G
  generateState: (gen: G) => PhaseState<unknown>
  initialDraft: () => D
  syncDraft: (gen: G, draft: D) => void
  enrich: (gen: G, sprite: Sprite, draft: D, signal: AbortSignal) => Promise<void>
  enrichErrorMessage: LocaleMessage
  generate: (gen: G, input: { settings: D; referenceImageSelection: ReferenceImageSelection }) => Promise<void>
  generateErrorMessage: LocaleMessage
}) {
  const ensureSignedIn = useEnsureSignedIn()
  const draft = reactive(options.initialDraft()) as D
  const referenceSelection = shallowRef<ReferenceImageSelection>(null)
  const enriching = ref(false)
  let enrichController: AbortController | null = null

  function abortEnrich() {
    enrichController?.abort(new Cancelled('enrich cancelled'))
    enrichController = null
    enriching.value = false
  }
  onScopeDispose(abortEnrich)

  function syncFromGen() {
    abortEnrich()
    const gen = options.gen()
    options.syncDraft(gen, draft)
    referenceSelection.value = gen.currentVersion?.referenceImageSelection ?? gen.referenceImageSelection
  }

  // Watch identity + version cursor rather than `gen` reference so unrelated Undo/Redo does not wipe form input.
  watch([() => options.gen().id, () => options.gen().versionIndex, () => options.gen().currentTaskId], syncFromGen, {
    immediate: true
  })

  const handleEnrich = useMessageHandle(async () => {
    const gen = options.gen()
    await ensureSignedIn()
    // The active generation may have changed while the sign-in dialog was open.
    if (options.gen() !== gen) return
    const sprite = gen.sprite
    if (sprite == null) throw new Error('parent sprite expected')
    abortEnrich()
    const controller = new AbortController()
    enrichController = controller
    enriching.value = true
    try {
      await options.enrich(gen, sprite, draft, controller.signal)
    } catch (err) {
      if (controller.signal.aborted || err instanceof Cancelled) return
      throw err
    } finally {
      if (enrichController === controller) {
        enrichController = null
        enriching.value = false
      }
    }
  }, options.enrichErrorMessage).fn

  const handleGenerate = useMessageHandle(async () => {
    const gen = options.gen()
    await ensureSignedIn()
    // The active generation may have changed while the sign-in dialog was open.
    if (options.gen() !== gen) return
    const input = {
      settings: { ...draft },
      referenceImageSelection: referenceSelection.value
    }
    try {
      await options.generate(gen, input)
    } catch (err) {
      // Inline failure state is already rendered by `generateState`.
      if (err instanceof Cancelled || options.generateState(gen).status === 'failed') return
      throw err
    }
  }, options.generateErrorMessage).fn

  const readonly = computed(() => options.gen().result != null)
  const isGenerating = computed(() => options.generateState(options.gen()).status === 'running')
  const isFinishing = computed(() => options.gen().finishState.status === 'running')
  const isEnriching = computed(() => enriching.value || options.gen().enrichState.status === 'running')
  const disabled = computed(() => isGenerating.value || isFinishing.value)
  const submitDisabled = computed(() => isEnriching.value || isFinishing.value || draft.description === '')
  const submitText = computed(() => {
    const gen = options.gen()
    if (gen.versions.length === 0 && options.generateState(gen).status === 'initial') {
      return { en: 'Generate', zh: '生成' }
    }
    return { en: 'Regenerate', zh: '重新生成' }
  })

  return {
    draft,
    referenceSelection,
    readonly,
    isGenerating,
    isEnriching,
    disabled,
    submitDisabled,
    submitText,
    handleEnrich,
    handleGenerate
  }
}
