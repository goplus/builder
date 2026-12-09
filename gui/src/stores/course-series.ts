import { computed, toRef, toValue, type WatchSource } from 'vue'

import { useAction } from '@/utils/exception'
import { composeQuery, useQuery, useQueryCache, useQueryWithCache, QueryMode, type QueryRet } from '@/utils/query'
import type { ProjectData } from '@/apis/project'
import * as apis from '@/apis/course-series'

import { useSignedIn } from './user'

const seriesQueryKeyPrefix = 'course-series'
const seriesCoursesQueryKeyPrefix = 'course-series-courses'

type SeriesQueryFilter = { seriesID?: string | null; username?: string | null }

function getSeriesQueryKey(filter: SeriesQueryFilter) {
  return [seriesQueryKeyPrefix, filter]
}

function getSeriesCoursesQueryKey(filter: SeriesQueryFilter) {
  return [seriesCoursesQueryKeyPrefix, filter]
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
    queryKey: computed(() => getSeriesQueryKey({ seriesID: seriesIDRef.value, username: signedIn.username })),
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
    queryKey: computed(() => getSeriesCoursesQueryKey({ seriesID: seriesIDRef.value, username: signedIn.username })),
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

export type SeriesWithCourses = {
  series: apis.CourseSeries
  /** Accessible course projects in lesson order. */
  courses: ProjectData[]
}

/** Publish a series and its complete course list together, retaining the previous pair during background refresh. */
export function useSeriesWithCourses(
  seriesID: WatchSource<string>,
  options?: { mode?: QueryMode }
): QueryRet<SeriesWithCourses>
export function useSeriesWithCourses(
  seriesID: WatchSource<string | null>,
  options?: { mode?: QueryMode }
): QueryRet<{ series: apis.CourseSeries | null; courses: ProjectData[] }>
export function useSeriesWithCourses(seriesID: WatchSource<string | null>, options: { mode?: QueryMode } = {}) {
  const signedIn = useSignedIn()
  // Wait for invalidated children before replacing the pair, even when the parent refreshes in the background.
  const series = useSeries(seriesID, { mode: QueryMode.BlockingRefresh })
  const courses = useSeriesCourses(seriesID, { mode: QueryMode.BlockingRefresh })
  return useQuery({
    queryFn: async (ctx) => {
      const [seriesValue, coursesValue] = await Promise.all([composeQuery(ctx, series), composeQuery(ctx, courses)])
      return { series: seriesValue, courses: coursesValue }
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
        queryCache.invalidate(getSeriesQueryKey({ seriesID: courseSeriesID }))
        if (params.courses != null) queryCache.invalidate(getSeriesCoursesQueryKey({ seriesID: courseSeriesID }))
        throw e
      }
      // The owner's response can include courses other viewers cannot see.
      queryCache.invalidate(getSeriesQueryKey({ seriesID: series.id }))
      queryCache.invalidateWithOptimisticValue(
        getSeriesQueryKey({ seriesID: series.id, username: series.owner }),
        series
      )
      // Which courses the series holds, and in what order, may have changed; the new list is not known here.
      if (params.courses != null) queryCache.invalidate(getSeriesCoursesQueryKey({ seriesID: series.id }))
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
      queryCache.invalidate(getSeriesQueryKey({ seriesID: courseSeriesID }))
      queryCache.invalidate(getSeriesCoursesQueryKey({ seriesID: courseSeriesID }))
    },
    { en: 'Failed to delete course series', zh: '删除课程系列失败' }
  )
}

export type DeleteCourseSeries = ReturnType<typeof useDeleteCourseSeries>

/** Keeps cached series and their course lists in step with writes to courses. */
export function useCourseChangesInSeries() {
  const queryCache = useQueryCache()
  return {
    invalidateCourses(seriesID?: string) {
      const filter = seriesID == null ? {} : { seriesID }
      queryCache.invalidate(getSeriesCoursesQueryKey(filter))
      queryCache.invalidate(getSeriesQueryKey(filter))
    }
  }
}
