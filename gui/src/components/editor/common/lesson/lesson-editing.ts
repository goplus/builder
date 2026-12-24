import { watch, type WatchSource } from 'vue'
import type { CloudProjectRecord } from '@/models/common/cloud'
import { useLessonChangesInCourse } from '@/stores/course'

/** Refreshes cached courses and their lesson lists when the edited project revision changes. */
export function useInvalidateCourseLessons(record: WatchSource<CloudProjectRecord | null>) {
  const { invalidateLessons } = useLessonChangesInCourse()
  watch(
    record,
    (record, _, onCleanup) => {
      if (record != null)
        onCleanup(
          watch(
            () => record.revision,
            () => invalidateLessons()
          )
        )
    },
    { flush: 'sync' }
  )
}
