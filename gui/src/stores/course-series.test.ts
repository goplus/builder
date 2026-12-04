import { flushPromises } from '@vue/test-utils'
import { QueryClient } from '@tanstack/vue-query'
import { ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { QueryMode, useQueryCache } from '@/utils/query'
import { withQueryClient } from '@/utils/test'
import { makeProject } from '@/apis/project-test'
import { ProjectType, Visibility, type ProjectData } from '@/apis/project'
import type { CourseSeries } from '@/apis/course-series'
import {
  useCourseChangesInSeries,
  useDeleteCourseSeries,
  useSeries,
  useSeriesCourses,
  useSeriesWithCourses,
  useUpdateCourseSeries
} from './course-series'

const viewer = ref<string | null>('curator')
vi.mock('./user', () => ({
  useSignedIn: () => ({
    get username() {
      return viewer.value
    }
  })
}))

const apis = vi.hoisted(() => ({
  getCourseSeries: vi.fn(),
  listCourses: vi.fn(),
  updateCourseSeries: vi.fn(),
  deleteCourseSeries: vi.fn()
}))

vi.mock('@/apis/course-series', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/apis/course-series')>()),
  getCourseSeries: apis.getCourseSeries,
  listAllCourseSeriesCourses: apis.listCourses,
  updateCourseSeries: apis.updateCourseSeries,
  deleteCourseSeries: apis.deleteCourseSeries
}))

function seriesKey(seriesID: string, username: string | null = 'curator') {
  return ['course-series', { seriesID, username }]
}

function coursesKey(seriesID: string, username: string | null = 'curator') {
  return ['course-series-courses', { seriesID, username }]
}

function makeCourse(id: string): ProjectData {
  return { ...makeProject(id), id, owner: 'curator', type: ProjectType.PlaygroundCourse }
}

function makeSeries(id: string, ids: string[]) {
  return {
    id,
    owner: 'curator',
    kind: 'playground',
    title: `Series ${id}`,
    courses: ids.map((id) => `curator/${id}`),
    units: [] as CourseSeries['units']
  } as CourseSeries
}

describe('course series writes', () => {
  let queryClient: QueryClient

  beforeEach(() => {
    queryClient = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } })
    apis.listCourses.mockReset()
    apis.getCourseSeries.mockReset()
    viewer.value = 'curator'
    apis.updateCourseSeries.mockReset()
    apis.deleteCourseSeries.mockReset()
  })

  // A refetch `vue-query` has scheduled for later must not reach into the next test, with its mocks.
  afterEach(() => {
    queryClient.clear()
    vi.restoreAllMocks()
  })

  it('reads the selected series and clears it without a request when its ID becomes null', async () => {
    const id = ref<string | null>('40')
    apis.getCourseSeries.mockResolvedValue(makeSeries('40', ['2338']))
    const series = withQueryClient(queryClient, () => useSeries(id))
    await flushPromises()
    expect(series.data.value?.id).toBe('40')
    id.value = null
    await flushPromises()
    expect(series.data.value).toBeNull()
    expect(series.error.value).toBeNull()
    expect(series.isLoading.value).toBe(false)
    expect(apis.getCourseSeries).toHaveBeenCalledOnce()
  })

  it('publishes the saved series and makes a snapshot reader wait for the invalidated list', async () => {
    queryClient.setQueryData(seriesKey('40'), makeSeries('40', ['2338']))
    queryClient.setQueryData(coursesKey('40'), [makeCourse('2338')])
    const after = makeSeries('40', ['2338', '2340'])
    apis.updateCourseSeries.mockResolvedValue(after)
    const updateCourseSeries = withQueryClient(queryClient, () => useUpdateCourseSeries())

    await updateCourseSeries('40', { courses: ['curator/2338', 'curator/2340'] })

    expect(queryClient.getQueryData(seriesKey('40'))).toEqual(after)
    expect(queryClient.getQueryState(seriesKey('40'))?.isInvalidated).toBe(true)
    expect(queryClient.getQueryState(coursesKey('40'))?.isInvalidated).toBe(true)
    apis.listCourses.mockResolvedValue([makeCourse('2338'), makeCourse('2340')])
    const courses = withQueryClient(queryClient, () => useSeriesCourses(() => '40', { mode: QueryMode.Snapshot }))
    expect(courses.isLoading.value).toBe(true)
    await flushPromises()
    expect(courses.data.value).toEqual([makeCourse('2338'), makeCourse('2340')])
  })

  it('refreshes the course list of a series a page is showing, which keeps it until the fresh one arrives', async () => {
    let resolveFresh!: (value: unknown) => void
    apis.listCourses
      .mockResolvedValueOnce([makeCourse('2338')])
      .mockReturnValueOnce(new Promise((resolve) => (resolveFresh = resolve)))
    const courses = withQueryClient(queryClient, () => useSeriesCourses(() => '40'))
    await flushPromises()
    apis.updateCourseSeries.mockResolvedValue(makeSeries('40', ['2338', '2340']))
    const updateCourseSeries = withQueryClient(queryClient, () => useUpdateCourseSeries())

    await updateCourseSeries('40', { courses: ['curator/2338', 'curator/2340'] })
    await vi.waitFor(() => expect(apis.listCourses).toHaveBeenCalledTimes(2))

    // Background readers keep the current list until the refresh succeeds.
    expect(courses.isLoading.value).toBe(false)
    expect(courses.data.value).toEqual([makeCourse('2338')])
    resolveFresh([makeCourse('2338'), makeCourse('2340')])
    await vi.waitFor(() => expect(courses.data.value).toEqual([makeCourse('2338'), makeCourse('2340')]))
  })

  it('invalidates both series and list when changing units', async () => {
    queryClient.setQueryData(seriesKey('40'), makeSeries('40', ['2338']))
    queryClient.setQueryData(coursesKey('40'), [makeCourse('2338')])
    const units = [{ id: 'unit', title: 'Basics', courses: ['curator/2340', 'curator/2338'] }]
    const saved = { ...makeSeries('40', ['2340', '2338']), units }
    apis.updateCourseSeries.mockResolvedValue(saved)
    const update = withQueryClient(queryClient, () => useUpdateCourseSeries())

    await update('40', { units, courses: saved.courses })

    expect(queryClient.getQueryData(seriesKey('40'))).toEqual(saved)
    expect(queryClient.getQueryState(seriesKey('40'))?.isInvalidated).toBe(true)
    expect(queryClient.getQueryState(coursesKey('40'))?.isInvalidated).toBe(true)
  })

  it('invalidates a series and list after an uncertain write failure', async () => {
    queryClient.setQueryData(seriesKey('40'), makeSeries('40', ['2338']))
    queryClient.setQueryData(coursesKey('40'), [makeCourse('2338')])
    apis.updateCourseSeries.mockRejectedValue(new Error('timeout'))
    const updateCourseSeries = withQueryClient(queryClient, () => useUpdateCourseSeries())

    await expect(updateCourseSeries('40', { courses: ['curator/2340'] })).rejects.toThrow()

    expect(queryClient.getQueryState(seriesKey('40'))?.isInvalidated).toBe(true)
    expect(queryClient.getQueryState(coursesKey('40'))?.isInvalidated).toBe(true)
  })

  it('invalidates a deleted series and its course list', async () => {
    queryClient.setQueryData(seriesKey('40'), makeSeries('40', ['2338']))
    queryClient.setQueryData(coursesKey('40'), [makeCourse('2338')])
    apis.deleteCourseSeries.mockResolvedValue(undefined)
    const deleteCourseSeries = withQueryClient(queryClient, () => useDeleteCourseSeries())

    await deleteCourseSeries('40')

    expect(queryClient.getQueryState(seriesKey('40'))?.isInvalidated).toBe(true)
    expect(queryClient.getQueryState(coursesKey('40'))?.isInvalidated).toBe(true)
  })

  it.each([QueryMode.BackgroundRefresh, QueryMode.BlockingRefresh, QueryMode.Snapshot])(
    'publishes series and courses as a pair in %s mode',
    async (mode) => {
      const original = makeSeries('40', ['1'])
      const originalCourses = [makeCourse('1')]
      const updated = makeSeries('40', ['2', '1'])
      const updatedCourses = [makeCourse('2'), makeCourse('1')]
      queryClient.setQueryData(seriesKey('40'), original)
      queryClient.setQueryData(coursesKey('40'), originalCourses)
      let finishSeries!: (series: CourseSeries) => void
      let finishCourses!: (courses: ProjectData[]) => void
      apis.getCourseSeries.mockImplementation(
        () =>
          new Promise((resolve) => {
            finishSeries = resolve
          })
      )
      apis.listCourses.mockImplementation(
        () =>
          new Promise((resolve) => {
            finishCourses = resolve
          })
      )
      const query = withQueryClient(queryClient, () => useSeriesWithCourses(() => '40', { mode }))
      await flushPromises()
      expect(query.data.value).toEqual({ series: original, courses: originalCourses })
      apis.updateCourseSeries.mockResolvedValue(updated)
      const update = withQueryClient(queryClient, () => useUpdateCourseSeries())
      await update('40', { courses: updated.courses })
      await flushPromises()
      if (mode === QueryMode.BlockingRefresh) {
        expect(query.data.value).toBeNull()
        expect(query.isLoading.value).toBe(true)
      } else {
        expect(query.data.value).toEqual({ series: original, courses: originalCourses })
        expect(query.isLoading.value).toBe(false)
      }
      finishSeries(updated)
      await flushPromises()
      expect(query.data.value).toEqual(
        mode === QueryMode.BlockingRefresh ? null : { series: original, courses: originalCourses }
      )
      finishCourses(updatedCourses)
      await flushPromises()
      expect(query.data.value).toEqual(
        mode === QueryMode.Snapshot
          ? { series: original, courses: originalCourses }
          : { series: updated, courses: updatedCourses }
      )
      if (mode === QueryMode.Snapshot) {
        apis.getCourseSeries.mockResolvedValue(updated)
        apis.listCourses.mockResolvedValue(updatedCourses)
        query.refetch()
        expect(query.data.value).toBeNull()
        expect(query.isLoading.value).toBe(true)
        await flushPromises()
        expect(query.data.value).toEqual({ series: updated, courses: updatedCourses })
      }
    }
  )

  it.each([QueryMode.BackgroundRefresh, QueryMode.BlockingRefresh])(
    'exposes a pair refresh failure and recovers through one refetch in %s mode',
    async (mode) => {
      queryClient.setDefaultOptions({ queries: { retry: false, gcTime: Infinity } })
      const series = makeSeries('40', ['1'])
      const courses = [makeCourse('1')]
      queryClient.setQueryData(seriesKey('40'), series)
      queryClient.setQueryData(coursesKey('40'), courses)
      const query = withQueryClient(queryClient, () => useSeriesWithCourses(() => '40', { mode }))
      await flushPromises()
      apis.getCourseSeries.mockRejectedValueOnce(new Error('offline'))
      apis.listCourses.mockResolvedValue(courses)
      const cache = withQueryClient(queryClient, useQueryCache)
      await Promise.all([cache.invalidate(seriesKey('40')), cache.invalidate(coursesKey('40'))])
      await flushPromises()
      expect(query.isLoading.value).toBe(false)
      expect(query.error.value).not.toBeNull()
      expect(query.data.value).toEqual(mode === QueryMode.BackgroundRefresh ? { series, courses } : null)
      apis.getCourseSeries.mockResolvedValue(series)
      query.refetch()
      await flushPromises()
      expect(query.error.value).toBeNull()
      expect(query.data.value).toEqual({ series, courses })
      const changed = { ...series, title: 'Another update' }
      apis.getCourseSeries.mockResolvedValue(changed)
      await cache.invalidate(seriesKey('40'))
      await flushPromises()
      expect(query.data.value?.series.title).toBe('Another update')
    }
  )

  it('restarts an explicit snapshot read when a partially loaded pair is invalidated again', async () => {
    queryClient.setDefaultOptions({ queries: { retry: false, gcTime: Infinity } })
    const initial = makeSeries('40', ['a'])
    queryClient.setQueryData(seriesKey('40'), initial)
    queryClient.setQueryData(coursesKey('40'), [makeCourse('a')])
    const query = withQueryClient(queryClient, () => useSeriesWithCourses(() => '40', { mode: QueryMode.Snapshot }))
    const cache = withQueryClient(queryClient, useQueryCache)
    await flushPromises()
    apis.getCourseSeries.mockResolvedValue(initial)
    apis.listCourses.mockResolvedValue([makeCourse('a')])
    await Promise.all([cache.invalidate(seriesKey('40')), cache.invalidate(coursesKey('40'))])
    await flushPromises()

    let finishFirstSeries!: (series: CourseSeries) => void
    let finishFirstCourses!: (courses: ProjectData[]) => void
    apis.getCourseSeries.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishFirstSeries = resolve
        })
    )
    apis.listCourses.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishFirstCourses = resolve
        })
    )
    query.refetch()
    await flushPromises()
    finishFirstSeries(makeSeries('40', ['b']))
    await flushPromises()
    apis.getCourseSeries.mockResolvedValue(makeSeries('40', ['c']))
    apis.listCourses.mockResolvedValue([makeCourse('c')])
    await Promise.all([cache.invalidate(seriesKey('40')), cache.invalidate(coursesKey('40'))])
    await flushPromises()
    expect(query.data.value).toEqual({ series: makeSeries('40', ['c']), courses: [makeCourse('c')] })
    expect(apis.getCourseSeries).toHaveBeenCalledTimes(3)
    expect(apis.listCourses).toHaveBeenCalledTimes(3)
    // A cancelled request whose implementation ignores its signal must not overwrite the new pair.
    finishFirstCourses([makeCourse('b')])
    await flushPromises()
    expect(query.data.value?.courses.map((course) => course.id)).toEqual(['c'])
  })

  it.each([QueryMode.BackgroundRefresh, QueryMode.Snapshot])(
    'clears the old pair when series identity changes in %s mode',
    async (mode) => {
      queryClient.setDefaultOptions({ queries: { retry: false, gcTime: Infinity } })
      const id = ref('A')
      queryClient.setQueryData(seriesKey('A'), makeSeries('A', ['a']))
      queryClient.setQueryData(coursesKey('A'), [makeCourse('a')])
      const query = withQueryClient(queryClient, () => useSeriesWithCourses(id, { mode }))
      await flushPromises()
      let fail!: (reason: Error) => void
      apis.getCourseSeries.mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            fail = reject
          })
      )
      apis.listCourses.mockResolvedValue([makeCourse('b')])
      id.value = 'B'
      await flushPromises()
      expect(query.isLoading.value).toBe(true)
      expect(query.data.value).toBeNull()
      fail(new Error('B unavailable'))
      await flushPromises()
      expect(query.isLoading.value).toBe(false)
      expect(query.data.value).toBeNull()
      expect(query.error.value).not.toBeNull()
    }
  )

  it('refreshes the shared complete list after a course is deleted', async () => {
    let courses = ['1', '2', '3', '4'].map(makeCourse)
    apis.listCourses.mockImplementation(async () => courses)
    const list = withQueryClient(queryClient, () => useSeriesCourses(() => '40'))
    await flushPromises()
    expect(list.data.value).toEqual(courses)

    const changes = withQueryClient(queryClient, () => useCourseChangesInSeries())
    courses = courses.slice(1)
    changes.invalidateCourses()

    await vi.waitFor(() => expect(list.data.value).toEqual(courses))
  })

  it('keeps private series members out of a guest snapshot when accounts change', async () => {
    const privateCourse = { ...makeCourse('private'), visibility: Visibility.Private }
    const owner = makeSeries('40', ['private'])
    const guest = makeSeries('40', [])
    apis.getCourseSeries.mockResolvedValueOnce(owner).mockResolvedValue(guest)
    apis.listCourses.mockResolvedValueOnce([privateCourse]).mockResolvedValue([])
    const query = withQueryClient(queryClient, () => useSeriesWithCourses(() => '40', { mode: QueryMode.Snapshot }))
    await flushPromises()
    expect(query.data.value?.courses).toEqual([privateCourse])
    viewer.value = null
    await flushPromises()
    expect(query.data.value).toEqual({ series: guest, courses: [] })
  })

  it('returns an empty pair when no series is selected', async () => {
    const query = withQueryClient(queryClient, () => useSeriesWithCourses(() => null))
    await flushPromises()

    expect(query.data.value).toEqual({ series: null, courses: [] })
  })

  it('invalidates both caches for the owner and other viewers when a course revision changes', () => {
    const owned = coursesKey('40')
    const guest = coursesKey('40', null)
    const guestSeries = seriesKey('40', null)
    const ownedSeries = seriesKey('40')
    const course = makeCourse('first')
    queryClient.setQueryData(owned, [course])
    queryClient.setQueryData(guest, [course])
    queryClient.setQueryData(guestSeries, makeSeries('40', ['first']))
    queryClient.setQueryData(ownedSeries, makeSeries('40', ['first']))
    const changes = withQueryClient(queryClient, useCourseChangesInSeries)
    changes.invalidateCourses()
    expect(queryClient.getQueryState(owned)?.isInvalidated).toBe(true)
    expect(queryClient.getQueryState(ownedSeries)?.isInvalidated).toBe(true)
    expect(queryClient.getQueryState(guest)?.isInvalidated).toBe(true)
    expect(queryClient.getQueryState(guestSeries)?.isInvalidated).toBe(true)
  })
})
