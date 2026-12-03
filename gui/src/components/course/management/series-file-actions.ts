import { selectFile } from '@/utils/file'
import type { CourseSeries } from '@/apis/course-series'
import { getCourseSeriesWithCourses } from '@/stores/course-series'
import { useModal } from '@/components/ui'
import CourseSeriesExportModal from './CourseSeriesExportModal.vue'
import CourseSeriesImportModal from './CourseSeriesImportModal.vue'

/**
 * Export a series to a course series file, and import files into a series or as a new one, each in a dialog that shows
 * how it goes.
 */
export function useCourseSeriesFileActions() {
  const invokeExportModal = useModal(CourseSeriesExportModal)
  const invokeImportModal = useModal(CourseSeriesImportModal)

  function exportSeries(courseSeries: CourseSeries) {
    return invokeExportModal({ courseSeries })
  }

  /** Replace the courses of `courseSeries` with those of a file the author picks. */
  async function importIntoSeries(courseSeries: CourseSeries, signal: AbortSignal) {
    const file = await selectFile({ accept: ['xbcs.zip'] })
    const target = await getCourseSeriesWithCourses(courseSeries.id, signal)
    return invokeImportModal({ file, target, newSeriesOrder: target.order })
  }

  /** Create a series, of the kind the file holds, from a file the author picks. */
  async function importAsNewSeries(
    /** The `order` of the new series. */
    order: number
  ) {
    const file = await selectFile({ accept: ['xbcs.zip'] })
    return invokeImportModal({ file, target: null, newSeriesOrder: order })
  }

  return { exportSeries, importIntoSeries, importAsNewSeries }
}
