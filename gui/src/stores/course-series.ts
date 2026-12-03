import { computed, toRef, toValue, type WatchSource } from 'vue'

import { stringifyProjectFullName, type ProjectData } from '@/apis/project'
import * as apis from '@/apis/course-series'
import { useAction } from '@/utils/exception'
import { composeQuery, useQuery, useQueryCache, useQueryWithCache, QueryMode, type QueryRet } from '@/utils/query'

import { useSignedIn } from './user'

const seriesQueryKeyPrefix = 'course-series'
const seriesCoursesQueryKeyPrefix = 'course-series-courses'

export type CourseSeriesDetail = apis.CourseSeries & {
  /** Accessible course projects in lesson order. */
  courseProjects: ProjectData[]
}

export async function getCourseSeriesWithCourses(id: string, signal?: AbortSignal): Promise<CourseSeriesDetail> {
  const [series, courseProjects] = await Promise.all([
    apis.getCourseSeries(id, signal),
    apis.listAllCourseSeriesCourses(id, signal)
  ])
  return { ...series, courseProjects }
}

const staleTime = 5 * 60 * 1000

export function useSeries(seriesID: WatchSource<string>, options?: { mode?: QueryMode }): QueryRet<apis.CourseSeries>
export function useSeries(
  seriesID: WatchSource<string | null>,
  options?: { mode?: QueryMode }
): QueryRet<apis.CourseSeries | null>
export function useSeries(seriesID: WatchSource<string | null>, options: { mode?: QueryMode } = {}) {
  const signedIn = useSignedIn()
  const seriesIDRef = toRef(seriesID)
  return useQueryWithCache({
    mode: options.mode,
    queryKey: computed(() => [seriesQueryKeyPrefix, { seriesID: seriesIDRef.value, username: signedIn.username }]),
    queryFn: (signal) =>
      seriesIDRef.value == null ? Promise.resolve(null) : apis.getCourseSeries(seriesIDRef.value, signal),
    staleTime,
    failureSummaryMessage: { en: 'Failed to load course series', zh: '加载课程系列失败' }
  })
}

export function useSeriesCourses(seriesID: WatchSource<string | null>, options: { mode?: QueryMode } = {}) {
  const signedIn = useSignedIn()
  const seriesIDRef = toRef(seriesID)
  return useQueryWithCache({
    queryKey: computed(() => [
      seriesCoursesQueryKeyPrefix,
      { seriesID: seriesIDRef.value, username: signedIn.username }
    ]),
    mode: options.mode,
    async queryFn(signal) {
      const id = seriesIDRef.value
      if (id == null) return []
      return apis.listAllCourseSeriesCourses(id, signal)
    },
    staleTime,
    failureSummaryMessage: { en: 'Failed to load course list', zh: '加载课程列表失败' }
  })
}

/** Publish a series and its complete course list together, retaining the previous pair during background refresh. */
export function useSeriesWithCourses(
  seriesID: WatchSource<string>,
  options?: { mode?: QueryMode }
): QueryRet<CourseSeriesDetail>
export function useSeriesWithCourses(
  seriesID: WatchSource<string | null>,
  options?: { mode?: QueryMode }
): QueryRet<CourseSeriesDetail | null>
export function useSeriesWithCourses(seriesID: WatchSource<string | null>, options: { mode?: QueryMode } = {}) {
  const signedIn = useSignedIn()
  // Wait for invalidated children before replacing the pair, even when the parent refreshes in the background.
  const series = useSeries(seriesID, { mode: QueryMode.BlockingRefresh })
  const courses = useSeriesCourses(seriesID, { mode: QueryMode.BlockingRefresh })
  return useQuery({
    queryFn: async (ctx) => {
      const [seriesValue, coursesValue] = await Promise.all([composeQuery(ctx, series), composeQuery(ctx, courses)])
      return seriesValue == null ? null : { ...seriesValue, courseProjects: coursesValue }
    },
    failureSummaryMessage: { en: 'Failed to load course series', zh: '加载课程系列失败' },
    queryKey: () => [toValue(seriesID), signedIn.username],
    mode: options.mode ?? QueryMode.BackgroundRefresh
  })
}

export function useUpdateCourseSeries() {
  const queryCache = useQueryCache()
  return useAction(
    async function updateCourseSeries(
      courseSeriesID: string,
      params: apis.UpdateCourseSeriesParams,
      signal?: AbortSignal
    ) {
      let series: apis.CourseSeries
      try {
        series = await apis.updateCourseSeries(courseSeriesID, params, signal)
      } catch (e) {
        // A failed update may still have taken effect, its answer lost, so what is cached is no longer known.
        queryCache.invalidate([seriesQueryKeyPrefix, { seriesID: courseSeriesID }])
        if (params.courses != null) queryCache.invalidate([seriesCoursesQueryKeyPrefix, { seriesID: courseSeriesID }])
        throw e
      }
      // The owner's response can include courses other viewers cannot see.
      queryCache.invalidate([seriesQueryKeyPrefix, { seriesID: series.id }])
      queryCache.invalidateWithOptimisticValue(
        [seriesQueryKeyPrefix, { seriesID: series.id, username: series.owner }],
        series
      )
      // Which courses the series holds, and in what order, may have changed; the new list is not known here.
      if (params.courses != null) queryCache.invalidate([seriesCoursesQueryKeyPrefix, { seriesID: series.id }])
      return series
    },
    { en: 'Failed to update course series', zh: '更新课程系列失败' }
  )
}

export type UpdateCourseSeries = ReturnType<typeof useUpdateCourseSeries>

export function useDeleteCourseSeries() {
  const queryCache = useQueryCache()
  return useAction(
    async function deleteCourseSeries(courseSeriesID: string) {
      await apis.deleteCourseSeries(courseSeriesID)
      queryCache.invalidate([seriesQueryKeyPrefix, { seriesID: courseSeriesID }])
      queryCache.invalidate([seriesCoursesQueryKeyPrefix, { seriesID: courseSeriesID }])
    },
    { en: 'Failed to delete course series', zh: '删除课程系列失败' }
  )
}

export type DeleteCourseSeries = ReturnType<typeof useDeleteCourseSeries>

/** Keeps cached series and their course lists in step with writes to courses. */
export function useCourseChangesInSeries() {
  const queryCache = useQueryCache()
  return {
    invalidateCourses() {
      queryCache.invalidate([seriesCoursesQueryKeyPrefix])
    },
    updated(course: ProjectData, visibilityChanged = false) {
      // Only the owner may receive the project returned by a write. Other viewers refresh their own lists.
      queryCache.invalidate([seriesCoursesQueryKeyPrefix])
      queryCache.invalidateMatchingWithOptimisticUpdater<ProjectData[]>(
        [seriesCoursesQueryKeyPrefix, { username: course.owner }],
        (courses) => courses.map((c) => (c.id === course.id ? course : c))
      )
      if (visibilityChanged) queryCache.invalidate([seriesQueryKeyPrefix])
    },
    deleted(fullName: string) {
      queryCache.invalidateMatchingWithOptimisticUpdater<apis.CourseSeries>([seriesQueryKeyPrefix], (series) => ({
        ...series,
        courses: series.courses.filter((name) => name !== fullName),
        units: series.units.map((unit) => ({ ...unit, courses: unit.courses.filter((name) => name !== fullName) }))
      }))
      queryCache.invalidateMatchingWithOptimisticUpdater<ProjectData[]>([seriesCoursesQueryKeyPrefix], (courses) =>
        courses.filter((course) => stringifyProjectFullName(course.owner, course.name) !== fullName)
      )
    }
  }
}
