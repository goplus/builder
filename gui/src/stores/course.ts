import { computed, toRef, toValue, type WatchSource } from 'vue'

import { useAction } from '@/utils/exception'
import { composeQuery, useQuery, useQueryCache, useQueryWithCache, QueryMode, type QueryRet } from '@/utils/query'
import type { ProjectRecordData } from '@/apis/project'
import * as apis from '@/apis/course'

import { useSignedIn } from './user'

const courseQueryKeyPrefix = 'course'
const courseLessonsQueryKeyPrefix = 'course-lessons'

type CourseQueryFilter = { courseID?: string | null; username?: string | null }

function getCourseQueryKey(filter: CourseQueryFilter) {
  return [courseQueryKeyPrefix, filter]
}

function getCourseLessonsQueryKey(filter: CourseQueryFilter) {
  return [courseLessonsQueryKeyPrefix, filter]
}

const staleTime = 5 * 60 * 1000

export function useCourse(courseID: WatchSource<string>, options?: { mode?: QueryMode }): QueryRet<apis.Course>
export function useCourse(
  courseID: WatchSource<string | null>,
  options?: { mode?: QueryMode }
): QueryRet<apis.Course | null>
export function useCourse(courseID: WatchSource<string | null>, options: { mode?: QueryMode } = {}) {
  const signedIn = useSignedIn()
  const courseIDRef = toRef(courseID)
  return useQueryWithCache({
    mode: options.mode,
    queryKey: computed(() => getCourseQueryKey({ courseID: courseIDRef.value, username: signedIn.username })),
    queryFn: (signal) =>
      courseIDRef.value == null ? Promise.resolve(null) : apis.getCourse(courseIDRef.value, signal),
    staleTime,
    failureSummaryMessage: { en: 'Failed to load course', zh: '加载课程失败' }
  })
}

export function useCourseLessons(courseID: WatchSource<string | null>, options: { mode?: QueryMode } = {}) {
  const signedIn = useSignedIn()
  const courseIDRef = toRef(courseID)
  return useQueryWithCache({
    queryKey: computed(() => getCourseLessonsQueryKey({ courseID: courseIDRef.value, username: signedIn.username })),
    mode: options.mode,
    async queryFn(signal) {
      const id = courseIDRef.value
      if (id == null) return []
      return apis.listAllCourseLessons(id, signal)
    },
    staleTime,
    failureSummaryMessage: { en: 'Failed to load lessons', zh: '加载课程目录失败' }
  })
}

export type CourseWithLessons = {
  course: apis.Course
  /** Accessible lesson projects in lesson order. */
  lessons: ProjectRecordData[]
}

/** Publish a course and its complete lesson list together, retaining the previous pair during background refresh. */
export function useCourseWithLessons(
  courseID: WatchSource<string>,
  options?: { mode?: QueryMode }
): QueryRet<CourseWithLessons>
export function useCourseWithLessons(
  courseID: WatchSource<string | null>,
  options?: { mode?: QueryMode }
): QueryRet<{ course: apis.Course | null; lessons: ProjectRecordData[] }>
export function useCourseWithLessons(courseID: WatchSource<string | null>, options: { mode?: QueryMode } = {}) {
  const signedIn = useSignedIn()
  // Wait for invalidated children before replacing the pair, even when the parent refreshes in the background.
  const course = useCourse(courseID, { mode: QueryMode.BlockingRefresh })
  const lessons = useCourseLessons(courseID, { mode: QueryMode.BlockingRefresh })
  return useQuery({
    queryFn: async (ctx) => {
      const [courseValue, coursesValue] = await Promise.all([composeQuery(ctx, course), composeQuery(ctx, lessons)])
      return { course: courseValue, lessons: coursesValue }
    },
    failureSummaryMessage: { en: 'Failed to load course', zh: '加载课程失败' },
    queryKey: () => [toValue(courseID), signedIn.username],
    mode: options.mode ?? QueryMode.BackgroundRefresh
  })
}

export function useUpdateCourse() {
  const queryCache = useQueryCache()
  return useAction(
    async function updateCourse(courseID: string, params: apis.UpdateCourseParams, signal?: AbortSignal) {
      let course: apis.Course
      try {
        course = await apis.updateCourse(courseID, params, signal)
      } catch (e) {
        // A failed update may still have taken effect, its answer lost, so what is cached is no longer known.
        queryCache.invalidate(getCourseQueryKey({ courseID: courseID }))
        if (params.lessons != null) queryCache.invalidate(getCourseLessonsQueryKey({ courseID: courseID }))
        throw e
      }
      // The owner's response can include lessons other viewers cannot see.
      queryCache.invalidate(getCourseQueryKey({ courseID: course.id }))
      queryCache.invalidateWithOptimisticValue(
        getCourseQueryKey({ courseID: course.id, username: course.owner }),
        course
      )
      // Which lessons the course holds, and in what order, may have changed; the new list is not known here.
      if (params.lessons != null) queryCache.invalidate(getCourseLessonsQueryKey({ courseID: course.id }))
      return course
    },
    { en: 'Failed to update course', zh: '更新课程失败' }
  )
}

export type UpdateCourse = ReturnType<typeof useUpdateCourse>

export function useDeleteCourse() {
  const queryCache = useQueryCache()
  return useAction(
    async function deleteCourse(courseID: string) {
      await apis.deleteCourse(courseID)
      queryCache.invalidate(getCourseQueryKey({ courseID: courseID }))
      queryCache.invalidate(getCourseLessonsQueryKey({ courseID: courseID }))
    },
    { en: 'Failed to delete course', zh: '删除课程失败' }
  )
}

export type DeleteCourse = ReturnType<typeof useDeleteCourse>

/** Keeps cached courses and their lesson lists in step with writes to lessons. */
export function useLessonChangesInCourse() {
  const queryCache = useQueryCache()
  return {
    invalidateLessons(courseID?: string) {
      const filter = courseID == null ? {} : { courseID }
      queryCache.invalidate(getCourseLessonsQueryKey(filter))
      queryCache.invalidate(getCourseQueryKey(filter))
    }
  }
}
