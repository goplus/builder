import { ApiException, ApiExceptionCode } from '@/apis/common/exception'
import { deleteProject, parseProjectFullName, updateProject, type UpdateProjectParams } from '@/apis/project'
import { useAction } from '@/utils/exception'
import { useCourseChangesInSeries } from './course-series'

export function useUpdateCourse() {
  const inSeries = useCourseChangesInSeries()
  return useAction(
    async function updateCourse(owner: string, name: string, params: UpdateProjectParams, signal?: AbortSignal) {
      const course = await updateProject(owner, name, params, signal).catch((error) => {
        if (error instanceof ApiException && error.code === ApiExceptionCode.errorProjectStateMismatch) {
          inSeries.invalidateCourses()
        }
        throw error
      })
      inSeries.updated(course, params.visibility != null)
      return course
    },
    { en: 'Failed to update course', zh: '更新课程失败' }
  )
}

export function useDeleteCourse() {
  const inSeries = useCourseChangesInSeries()
  return useAction(
    async function deleteCourse(fullName: string) {
      const { owner, project } = parseProjectFullName(fullName)
      await deleteProject(owner, project)
      inSeries.deleted(fullName)
    },
    { en: 'Failed to delete course', zh: '删除课程失败' }
  )
}

export type DeleteCourse = ReturnType<typeof useDeleteCourse>
