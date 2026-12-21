import { watch, type WatchSource } from 'vue'
import type { IProject } from '@/models/project'
import { useLessonChangesInCourse } from '@/stores/course'

/** Refreshes cached courses and their lesson lists when the edited project revision changes. */
export function useInvalidateCourseLessons(project: WatchSource<IProject | null>) {
  const { invalidateLessons } = useLessonChangesInCourse()
  watch(
    project,
    (project, _, onCleanup) => {
      if (project != null)
        onCleanup(
          watch(
            () => project.revision,
            () => invalidateLessons()
          )
        )
    },
    { flush: 'sync' }
  )
}
