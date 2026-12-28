import { reactive } from 'vue'
import { useWatchResult } from '@/utils/utils'
import { ArtStyle, BackdropCategory, Perspective } from '@/apis/common'
import type { BackdropGen, BackdropGenSubmitInput } from '@/models/game/gen/backdrop-gen'

/** Form input for a backdrop generation, kept out of the model until it is submitted. */
export type BackdropGenDraft = BackdropGenSubmitInput & {
  enriched: boolean
}

function makeDraft(gen: BackdropGen): BackdropGenDraft {
  const version = gen.versions.current
  return reactive({
    name: gen.name,
    settings: {
      category: BackdropCategory.Unspecified,
      description: '',
      artStyle: ArtStyle.Unspecified,
      perspective: Perspective.Unspecified,
      ...version?.settings
    },
    referenceImage: version?.referenceImage ?? null,
    enriched: version != null
  }) as BackdropGenDraft
}

/** Returns the draft for the generation, which starts over from the current version whenever that changes. */
export function useBackdropGenDraft(getGen: () => BackdropGen | null) {
  return useWatchResult(
    () => [getGen()?.id, getGen()?.currentTaskId] as const,
    () => {
      const gen = getGen()
      return gen == null ? null : makeDraft(gen)
    }
  )
}
