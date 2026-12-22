import { selectFile } from '@/utils/file'
import type { Course } from '@/apis/course'
import { useModal } from '@/components/ui'
import CourseExportModal from './CourseExportModal.vue'
import CourseImportModal from './CourseImportModal.vue'
import { courseArchiveExtensions } from './course-file'

/**
 * Export a course to a course file, and import files into a course or as a new one, each in a dialog that shows
 * how it goes.
 */
export function useCourseFileActions() {
  const invokeExportModal = useModal(CourseExportModal)
  const invokeImportModal = useModal(CourseImportModal)

  function exportCourse(course: Course) {
    return invokeExportModal({ course })
  }

  /** Replace the lessons of `course` with those of a file the author picks. */
  async function importIntoCourse(course: Course) {
    const file = await selectFile({ accept: courseArchiveExtensions })
    return invokeImportModal({ file, course, newCourseOrder: course.order })
  }

  /** Create a course, of the kind the file holds, from a file the author picks. */
  async function importAsNewCourse(
    /** The `order` of the new course. */
    order: number
  ) {
    const file = await selectFile({ accept: courseArchiveExtensions })
    return invokeImportModal({ file, course: null, newCourseOrder: order })
  }

  return { exportCourse, importIntoCourse, importAsNewCourse }
}
