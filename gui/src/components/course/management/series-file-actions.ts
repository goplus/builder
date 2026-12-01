import { selectFile } from '@/utils/file'
import { getCourseSeries, type CourseSeries, type CourseSeriesDetail } from '@/apis/course-series'
import { useModal } from '@/components/ui'
import CourseSeriesExportModal from './CourseSeriesExportModal.vue'
import CourseSeriesImportModal from './CourseSeriesImportModal.vue'

export function useCourseSeriesFileActions() {
  const exportModal = useModal(CourseSeriesExportModal)
  const importModal = useModal(CourseSeriesImportModal)

  function exportSeries(series: CourseSeriesDetail) {
    return exportModal({ series })
  }

  async function importIntoSeries(series: CourseSeries, signal: AbortSignal) {
    const file = await selectFile({ accept: ['xbcs.zip'] })
    const target = await getCourseSeries(series.id, signal)
    return importModal({ file, target, newSeriesOrder: target.order })
  }

  async function importAsNewSeries(newSeriesOrder: number) {
    const file = await selectFile({ accept: ['xbcs.zip'] })
    return importModal({ file, target: null, newSeriesOrder })
  }

  return { exportSeries, importIntoSeries, importAsNewSeries }
}
