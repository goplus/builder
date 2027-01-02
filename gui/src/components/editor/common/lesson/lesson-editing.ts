import { watch, type WatchSource } from 'vue'
import type { CloudRecord } from '@/models/common/cloud/storage'
import { useLessonChangesInCourse } from '@/stores/course'

/** Refreshes cached courses and their lesson lists when the edited project revision changes. */
export function useInvalidateCourseLessons(cloudRecord: WatchSource<CloudRecord | null>) {
  const { invalidateLessons } = useLessonChangesInCourse()
  watch(
    cloudRecord,
    (cloudRecord, _, onCleanup) => {
      if (cloudRecord != null)
        onCleanup(
          watch(
            () => cloudRecord.data.revision,
            () => invalidateLessons()
          )
        )
    },
    { flush: 'sync' }
  )
}
