import { capture, DefaultException } from '@/utils/exception'
import { ApiException, ApiExceptionCode } from '@/apis/common/exception'
import { getCourse } from '@/apis/course'
import { deleteProject, parseProjectFullName } from '@/apis/project'
import type { DeleteCourse } from '@/stores/course'

/**
 * Delete a course together with its lessons, each of which belongs to that course alone. The lessons go first, and the
 * course only once all of them are gone, so that a failure leaves the lessons not deleted still in the course rather
 * than outside the course. The course is read first, for the lessons it holds now.
 */
export async function deleteCourseWithLessons(courseID: string, deleteCourse: DeleteCourse) {
  const { lessons } = await getCourse(courseID)
  const results = await Promise.allSettled(
    lessons.map(async (fullName) => {
      const { owner, project } = parseProjectFullName(fullName)
      try {
        await deleteProject(owner, project)
      } catch (error) {
        if (error instanceof ApiException && error.code === ApiExceptionCode.errorNotFound) return
        throw error
      }
    })
  )
  const failures = results.filter((result) => result.status === 'rejected')
  if (failures.length > 0) {
    for (const failure of failures) capture(failure.reason, 'failed to delete a lesson from a course')
    const deleted = lessons.length - failures.length
    throw new DefaultException({
      en: `${deleted} of ${lessons.length} lessons were deleted, but ${failures.length} could not be. The course and its remaining lessons were kept; try deleting it again.`,
      zh: `已删除 ${deleted} 节课，另有 ${failures.length} 节没能删除。课程及剩余的课已保留，可以再试一次。`
    })
  }
  await deleteCourse(courseID)
}
