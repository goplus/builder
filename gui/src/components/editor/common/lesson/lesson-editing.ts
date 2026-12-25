import { watch, type WatchSource } from 'vue'
import type { CloudProject } from '@/models/common/cloud/storage'
import { useLessonChangesInCourse } from '@/stores/course'

/** Refreshes cached courses and their lesson lists when the edited project revision changes. */
export function useInvalidateCourseLessons(cloudProject: WatchSource<CloudProject | null>) {
  const { invalidateLessons } = useLessonChangesInCourse()
  watch(
    cloudProject,
    (cloudProject, _, onCleanup) => {
      if (cloudProject != null)
        onCleanup(
          watch(
            () => cloudProject.projectData.revision,
            () => invalidateLessons()
          )
        )
    },
    { flush: 'sync' }
  )
}
