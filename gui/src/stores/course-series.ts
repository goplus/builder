import { computed, toRef, toValue, type WatchSource } from 'vue'

import { useAction } from '@/utils/exception'
import { composeQuery, useQuery, useQueryCache, useQueryWithCache, QueryMode, type QueryRet } from '@/utils/query'
import type { ProjectData } from '@/apis/project'
import * as apis from '@/apis/course-series'

import { useSignedIn } from './user'

const seriesQueryKeyPrefix = 'course-series'
const seriesCoursesQueryKeyPrefix = 'course-series-courses'

type SeriesQueryFilter = { courseID?: string | null; username?: string | null }

function getSeriesQueryKey(filter: SeriesQueryFilter) {
  return [seriesQueryKeyPrefix, filter]
}

function getSeriesCoursesQueryKey(filter: SeriesQueryFilter) {
  return [seriesCoursesQueryKeyPrefix, filter]
}

const staleTime = 5 * 60 * 1000

export function useSeries(courseID: WatchSource<string>, options?: { mode?: QueryMode }): QueryRet<apis.TutorialCourse>
export function useSeries(
  courseID: WatchSource<string | null>,
  options?: { mode?: QueryMode }
): QueryRet<apis.TutorialCourse | null>
export function useSeries(courseID: WatchSource<string | null>, options: { mode?: QueryMode } = {}) {
  const signedIn = useSignedIn()
  const seriesIDRef = toRef(courseID)
  return useQueryWithCache({
    mode: options.mode,
    queryKey: computed(() => getSeriesQueryKey({ courseID: seriesIDRef.value, username: signedIn.username })),
    queryFn: (signal) =>
      seriesIDRef.value == null ? Promise.resolve(null) : apis.getTutorialCourse(seriesIDRef.value, signal),
    staleTime,
    failureSummaryMessage: { en: 'Failed to load course series', zh: '加载课程系列失败' }
  })
}

export function useSeriesCourses(courseID: WatchSource<string | null>, options: { mode?: QueryMode } = {}) {
  const signedIn = useSignedIn()
  const seriesIDRef = toRef(courseID)
  return useQueryWithCache({
    queryKey: computed(() => getSeriesCoursesQueryKey({ courseID: seriesIDRef.value, username: signedIn.username })),
    mode: options.mode,
    async queryFn(signal) {
      const id = seriesIDRef.value
      if (id == null) return []
      return apis.listAllTutorialCourseLessons(id, signal)
    },
    staleTime,
    failureSummaryMessage: { en: 'Failed to load course list', zh: '加载课程列表失败' }
  })
}

export type SeriesWithCourses = {
  series: apis.TutorialCourse
  /** Accessible course projects in lesson order. */
  courses: ProjectData[]
}

/** Publish a series and its complete course list together, retaining the previous pair during background refresh. */
export function useSeriesWithCourses(
  courseID: WatchSource<string>,
  options?: { mode?: QueryMode }
): QueryRet<SeriesWithCourses>
export function useSeriesWithCourses(
  courseID: WatchSource<string | null>,
  options?: { mode?: QueryMode }
): QueryRet<{ series: apis.TutorialCourse | null; courses: ProjectData[] }>
export function useSeriesWithCourses(courseID: WatchSource<string | null>, options: { mode?: QueryMode } = {}) {
  const signedIn = useSignedIn()
  // Wait for invalidated children before replacing the pair, even when the parent refreshes in the background.
  const series = useSeries(courseID, { mode: QueryMode.BlockingRefresh })
  const courses = useSeriesCourses(courseID, { mode: QueryMode.BlockingRefresh })
  return useQuery({
    queryFn: async (ctx) => {
      const [seriesValue, coursesValue] = await Promise.all([composeQuery(ctx, series), composeQuery(ctx, courses)])
      return { series: seriesValue, courses: coursesValue }
    },
    failureSummaryMessage: { en: 'Failed to load course series', zh: '加载课程系列失败' },
    queryKey: () => [toValue(courseID), signedIn.username],
    mode: options.mode ?? QueryMode.BackgroundRefresh
  })
}

export function useUpdateCourseSeries() {
  const queryCache = useQueryCache()
  return useAction(
    async function updateTutorialCourse(
      courseSeriesID: string,
      params: apis.UpdateTutorialCourseParams,
      signal?: AbortSignal
    ) {
      let series: apis.TutorialCourse
      try {
        series = await apis.updateTutorialCourse(courseSeriesID, params, signal)
      } catch (e) {
        // A failed update may still have taken effect, its answer lost, so what is cached is no longer known.
        queryCache.invalidate(getSeriesQueryKey({ courseID: courseSeriesID }))
        if (params.courses != null) queryCache.invalidate(getSeriesCoursesQueryKey({ courseID: courseSeriesID }))
        throw e
      }
      // The owner's response can include courses other viewers cannot see.
      queryCache.invalidate(getSeriesQueryKey({ courseID: series.id }))
      queryCache.invalidateWithOptimisticValue(
        getSeriesQueryKey({ courseID: series.id, username: series.owner }),
        series
      )
      // Which courses the series holds, and in what order, may have changed; the new list is not known here.
      if (params.courses != null) queryCache.invalidate(getSeriesCoursesQueryKey({ courseID: series.id }))
      return series
    },
    { en: 'Failed to update course series', zh: '更新课程系列失败' }
  )
}

export type UpdateCourseSeries = ReturnType<typeof useUpdateCourseSeries>

export function useDeleteCourseSeries() {
  const queryCache = useQueryCache()
  return useAction(
    async function deleteTutorialCourse(courseSeriesID: string) {
      await apis.deleteTutorialCourse(courseSeriesID)
      queryCache.invalidate(getSeriesQueryKey({ courseID: courseSeriesID }))
      queryCache.invalidate(getSeriesCoursesQueryKey({ courseID: courseSeriesID }))
    },
    { en: 'Failed to delete course series', zh: '删除课程系列失败' }
  )
}

export type DeleteCourseSeries = ReturnType<typeof useDeleteCourseSeries>

/** Keeps cached series and their course lists in step with writes to courses. */
export function useCourseChangesInSeries() {
  const queryCache = useQueryCache()
  return {
    invalidateCourses(courseID?: string) {
      const filter = courseID == null ? {} : { courseID }
      queryCache.invalidate(getSeriesCoursesQueryKey(filter))
      queryCache.invalidate(getSeriesQueryKey(filter))
    }
  }
}
