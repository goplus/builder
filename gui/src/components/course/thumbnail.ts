import { cloudHelpers } from '@/models/common/cloud'
import { useAsyncComputed } from '@/utils/utils'

/** Render saved thumbnails directly. A creation form can show a bundled image until the author chooses one. */
export function useCourseThumbnailUrl(
  getThumbnail: () => string | null | undefined,
  getFallbackUrl?: () => string | undefined
) {
  return useAsyncComputed(async () => {
    const thumbnail = getThumbnail()
    return thumbnail ? cloudHelpers.universalUrlToWebUrl(thumbnail) : getFallbackUrl?.() ?? null
  })
}
