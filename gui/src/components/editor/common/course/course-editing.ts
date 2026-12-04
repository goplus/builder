import { watch, type WatchSource } from 'vue'
import type { IProject } from '@/models/project'
import { useCourseChangesInSeries } from '@/stores/course-series'

/** Refreshes cached series and their course lists when the edited project revision changes. */
export function useInvalidateSeriesCourses(project: WatchSource<IProject | null>) {
  const { invalidateCourses } = useCourseChangesInSeries()
  watch(
    project,
    (project, _, onCleanup) => {
      if (project != null)
        onCleanup(
          watch(
            () => project.revision,
            () => invalidateCourses()
          )
        )
    },
    { flush: 'sync' }
  )
}
