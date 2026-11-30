import { computed, toRef, type WatchSource } from 'vue'

import * as apis from '@/apis/course-series'
import { useAction } from '@/utils/exception'
import { useQueryCache, useQueryWithCache, type QueryMode, type QueryRet } from '@/utils/query'

import { useSignedIn } from './user'

function getSeriesQueryKey(seriesID: string | null) {
  return ['course-series', seriesID]
}

export function useSeries(
  seriesID: WatchSource<string>,
  options?: { mode?: QueryMode }
): QueryRet<apis.CourseSeriesDetail>
export function useSeries(
  seriesID: WatchSource<string | null>,
  options?: { mode?: QueryMode }
): QueryRet<apis.CourseSeriesDetail | null>
export function useSeries(seriesID: WatchSource<string | null>, options: { mode?: QueryMode } = {}) {
  const signedIn = useSignedIn()
  const seriesIDRef = toRef(seriesID)
  return useQueryWithCache({
    mode: options.mode,
    queryKey: computed(() => [...getSeriesQueryKey(seriesIDRef.value), signedIn.username]),
    queryFn: (signal) =>
      seriesIDRef.value == null ? Promise.resolve(null) : apis.getCourseSeries(seriesIDRef.value, signal),
    staleTime: 0,
    failureSummaryMessage: { en: 'Failed to load course series', zh: '加载课程系列失败' }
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
      try {
        return await apis.updateCourseSeries(courseSeriesID, params, signal)
      } finally {
        // A lost response may hide a successful write. The next reader needs a fresh detail including its members.
        queryCache.invalidate(getSeriesQueryKey(courseSeriesID))
      }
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
      queryCache.invalidate(getSeriesQueryKey(courseSeriesID))
    },
    { en: 'Failed to delete course series', zh: '删除课程系列失败' }
  )
}

export type DeleteCourseSeries = ReturnType<typeof useDeleteCourseSeries>
