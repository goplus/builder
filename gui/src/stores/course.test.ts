import { flushPromises } from '@vue/test-utils'
import { QueryClient } from '@tanstack/vue-query'
import { ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { QueryMode, useQueryCache } from '@/utils/query'
import { withQueryClient } from '@/utils/test'
import { makeProject } from '@/apis/project-test'
import { ProjectType, Visibility, type ProjectRecordData } from '@/apis/project'
import type { Course } from '@/apis/course'
import {
  useLessonChangesInCourse,
  useDeleteCourse,
  useCourse,
  useCourseLessons,
  useCourseWithLessons,
  useUpdateCourse
} from './course'

const viewer = ref<string | null>('curator')
vi.mock('./user', () => ({
  useSignedIn: () => ({
    get username() {
      return viewer.value
    }
  })
}))

const apis = vi.hoisted(() => ({
  getCourse: vi.fn(),
  listLessons: vi.fn(),
  updateCourse: vi.fn(),
  deleteCourse: vi.fn()
}))

vi.mock('@/apis/course', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/apis/course')>()),
  getCourse: apis.getCourse,
  listAllCourseLessons: apis.listLessons,
  updateCourse: apis.updateCourse,
  deleteCourse: apis.deleteCourse
}))

function courseKey(courseID: string, username: string | null = 'curator') {
  return ['course', { courseID, username }]
}

function lessonsKey(courseID: string, username: string | null = 'curator') {
  return ['course-lessons', { courseID, username }]
}

function makeLessonProject(id: string): ProjectRecordData {
  return { ...makeProject(id), id, owner: 'curator', type: ProjectType.PlaygroundLesson }
}

function makeCourse(id: string, ids: string[]) {
  return {
    id,
    owner: 'curator',
    kind: 'playground',
    title: `Course ${id}`,
    lessons: ids.map((id) => `curator/${id}`),
    units: [] as Course['units']
  } as Course
}

describe('course writes', () => {
  let queryClient: QueryClient

  beforeEach(() => {
    queryClient = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } })
    apis.listLessons.mockReset()
    apis.getCourse.mockReset()
    viewer.value = 'curator'
    apis.updateCourse.mockReset()
    apis.deleteCourse.mockReset()
  })

  // A refetch `vue-query` has scheduled for later must not reach into the next test, with its mocks.
  afterEach(() => {
    queryClient.clear()
    vi.restoreAllMocks()
  })

  it('reads the selected course and clears it without a request when its ID becomes null', async () => {
    const id = ref<string | null>('40')
    apis.getCourse.mockResolvedValue(makeCourse('40', ['2338']))
    const course = withQueryClient(queryClient, () => useCourse(id))
    await flushPromises()
    expect(course.data.value?.id).toBe('40')
    id.value = null
    await flushPromises()
    expect(course.data.value).toBeNull()
    expect(course.error.value).toBeNull()
    expect(course.isLoading.value).toBe(false)
    expect(apis.getCourse).toHaveBeenCalledOnce()
  })

  it('publishes the saved course and makes a snapshot reader wait for the invalidated list', async () => {
    queryClient.setQueryData(courseKey('40'), makeCourse('40', ['2338']))
    queryClient.setQueryData(lessonsKey('40'), [makeLessonProject('2338')])
    const after = makeCourse('40', ['2338', '2340'])
    apis.updateCourse.mockResolvedValue(after)
    const updateCourse = withQueryClient(queryClient, () => useUpdateCourse())

    await updateCourse('40', { lessons: ['curator/2338', 'curator/2340'] })

    expect(queryClient.getQueryData(courseKey('40'))).toEqual(after)
    expect(queryClient.getQueryState(courseKey('40'))?.isInvalidated).toBe(true)
    expect(queryClient.getQueryState(lessonsKey('40'))?.isInvalidated).toBe(true)
    apis.listLessons.mockResolvedValue([makeLessonProject('2338'), makeLessonProject('2340')])
    const lessons = withQueryClient(queryClient, () => useCourseLessons(() => '40', { mode: QueryMode.Snapshot }))
    expect(lessons.isLoading.value).toBe(true)
    await flushPromises()
    expect(lessons.data.value).toEqual([makeLessonProject('2338'), makeLessonProject('2340')])
  })

  it('refreshes the lesson list of a course a page is showing, which keeps it until the fresh one arrives', async () => {
    let resolveFresh!: (value: unknown) => void
    apis.listLessons
      .mockResolvedValueOnce([makeLessonProject('2338')])
      .mockReturnValueOnce(new Promise((resolve) => (resolveFresh = resolve)))
    const lessons = withQueryClient(queryClient, () => useCourseLessons(() => '40'))
    await flushPromises()
    apis.updateCourse.mockResolvedValue(makeCourse('40', ['2338', '2340']))
    const updateCourse = withQueryClient(queryClient, () => useUpdateCourse())

    await updateCourse('40', { lessons: ['curator/2338', 'curator/2340'] })
    await vi.waitFor(() => expect(apis.listLessons).toHaveBeenCalledTimes(2))

    // Background readers keep the current list until the refresh succeeds.
    expect(lessons.isLoading.value).toBe(false)
    expect(lessons.data.value).toEqual([makeLessonProject('2338')])
    resolveFresh([makeLessonProject('2338'), makeLessonProject('2340')])
    await vi.waitFor(() => expect(lessons.data.value).toEqual([makeLessonProject('2338'), makeLessonProject('2340')]))
  })

  it('invalidates a course and list after an uncertain write failure', async () => {
    queryClient.setQueryData(courseKey('40'), makeCourse('40', ['2338']))
    queryClient.setQueryData(lessonsKey('40'), [makeLessonProject('2338')])
    apis.updateCourse.mockRejectedValue(new Error('timeout'))
    const updateCourse = withQueryClient(queryClient, () => useUpdateCourse())

    await expect(updateCourse('40', { lessons: ['curator/2340'] })).rejects.toThrow()

    expect(queryClient.getQueryState(courseKey('40'))?.isInvalidated).toBe(true)
    expect(queryClient.getQueryState(lessonsKey('40'))?.isInvalidated).toBe(true)
  })

  it('invalidates a deleted course and its lesson list', async () => {
    queryClient.setQueryData(courseKey('40'), makeCourse('40', ['2338']))
    queryClient.setQueryData(lessonsKey('40'), [makeLessonProject('2338')])
    apis.deleteCourse.mockResolvedValue(undefined)
    const deleteCourse = withQueryClient(queryClient, () => useDeleteCourse())

    await deleteCourse('40')

    expect(queryClient.getQueryState(courseKey('40'))?.isInvalidated).toBe(true)
    expect(queryClient.getQueryState(lessonsKey('40'))?.isInvalidated).toBe(true)
  })

  it.each([QueryMode.BackgroundRefresh, QueryMode.BlockingRefresh, QueryMode.Snapshot])(
    'publishes course and lessons as a pair in %s mode',
    async (mode) => {
      const original = makeCourse('40', ['1'])
      const originalLessons = [makeLessonProject('1')]
      const updated = makeCourse('40', ['2', '1'])
      const updatedLessons = [makeLessonProject('2'), makeLessonProject('1')]
      queryClient.setQueryData(courseKey('40'), original)
      queryClient.setQueryData(lessonsKey('40'), originalLessons)
      let finishCourse!: (course: Course) => void
      let finishLessons!: (lessons: ProjectRecordData[]) => void
      apis.getCourse.mockImplementation(
        () =>
          new Promise((resolve) => {
            finishCourse = resolve
          })
      )
      apis.listLessons.mockImplementation(
        () =>
          new Promise((resolve) => {
            finishLessons = resolve
          })
      )
      const query = withQueryClient(queryClient, () => useCourseWithLessons(() => '40', { mode }))
      await flushPromises()
      expect(query.data.value).toEqual({ course: original, lessons: originalLessons })
      apis.updateCourse.mockResolvedValue(updated)
      const update = withQueryClient(queryClient, () => useUpdateCourse())
      await update('40', { lessons: updated.lessons })
      await flushPromises()
      if (mode === QueryMode.BlockingRefresh) {
        expect(query.data.value).toBeNull()
        expect(query.isLoading.value).toBe(true)
      } else {
        expect(query.data.value).toEqual({ course: original, lessons: originalLessons })
        expect(query.isLoading.value).toBe(false)
      }
      finishCourse(updated)
      await flushPromises()
      expect(query.data.value).toEqual(
        mode === QueryMode.BlockingRefresh ? null : { course: original, lessons: originalLessons }
      )
      finishLessons(updatedLessons)
      await flushPromises()
      expect(query.data.value).toEqual(
        mode === QueryMode.Snapshot
          ? { course: original, lessons: originalLessons }
          : { course: updated, lessons: updatedLessons }
      )
      if (mode === QueryMode.Snapshot) {
        apis.getCourse.mockResolvedValue(updated)
        apis.listLessons.mockResolvedValue(updatedLessons)
        query.refetch()
        expect(query.data.value).toBeNull()
        expect(query.isLoading.value).toBe(true)
        await flushPromises()
        expect(query.data.value).toEqual({ course: updated, lessons: updatedLessons })
      }
    }
  )

  it.each([QueryMode.BackgroundRefresh, QueryMode.BlockingRefresh])(
    'exposes a pair refresh failure and recovers through one refetch in %s mode',
    async (mode) => {
      queryClient.setDefaultOptions({ queries: { retry: false, gcTime: Infinity } })
      const course = makeCourse('40', ['1'])
      const lessons = [makeLessonProject('1')]
      queryClient.setQueryData(courseKey('40'), course)
      queryClient.setQueryData(lessonsKey('40'), lessons)
      const query = withQueryClient(queryClient, () => useCourseWithLessons(() => '40', { mode }))
      await flushPromises()
      apis.getCourse.mockRejectedValueOnce(new Error('offline'))
      apis.listLessons.mockResolvedValue(lessons)
      const cache = withQueryClient(queryClient, useQueryCache)
      await Promise.all([cache.invalidate(courseKey('40')), cache.invalidate(lessonsKey('40'))])
      await flushPromises()
      expect(query.isLoading.value).toBe(false)
      expect(query.error.value).not.toBeNull()
      expect(query.data.value).toEqual(mode === QueryMode.BackgroundRefresh ? { course, lessons } : null)
      apis.getCourse.mockResolvedValue(course)
      query.refetch()
      await flushPromises()
      expect(query.error.value).toBeNull()
      expect(query.data.value).toEqual({ course, lessons })
      const changed = { ...course, title: 'Another update' }
      apis.getCourse.mockResolvedValue(changed)
      await cache.invalidate(courseKey('40'))
      await flushPromises()
      expect(query.data.value?.course.title).toBe('Another update')
    }
  )

  it('restarts an explicit snapshot read when a partially loaded pair is invalidated again', async () => {
    queryClient.setDefaultOptions({ queries: { retry: false, gcTime: Infinity } })
    const initial = makeCourse('40', ['a'])
    queryClient.setQueryData(courseKey('40'), initial)
    queryClient.setQueryData(lessonsKey('40'), [makeLessonProject('a')])
    const query = withQueryClient(queryClient, () => useCourseWithLessons(() => '40', { mode: QueryMode.Snapshot }))
    const cache = withQueryClient(queryClient, useQueryCache)
    await flushPromises()
    apis.getCourse.mockResolvedValue(initial)
    apis.listLessons.mockResolvedValue([makeLessonProject('a')])
    await Promise.all([cache.invalidate(courseKey('40')), cache.invalidate(lessonsKey('40'))])
    await flushPromises()

    let finishFirstCourse!: (course: Course) => void
    let finishFirstCourses!: (lessons: ProjectRecordData[]) => void
    apis.getCourse.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishFirstCourse = resolve
        })
    )
    apis.listLessons.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishFirstCourses = resolve
        })
    )
    query.refetch()
    await flushPromises()
    finishFirstCourse(makeCourse('40', ['b']))
    await flushPromises()
    apis.getCourse.mockResolvedValue(makeCourse('40', ['c']))
    apis.listLessons.mockResolvedValue([makeLessonProject('c')])
    await Promise.all([cache.invalidate(courseKey('40')), cache.invalidate(lessonsKey('40'))])
    await flushPromises()
    expect(query.data.value).toEqual({ course: makeCourse('40', ['c']), lessons: [makeLessonProject('c')] })
    expect(apis.getCourse).toHaveBeenCalledTimes(3)
    expect(apis.listLessons).toHaveBeenCalledTimes(3)
    // A cancelled request whose implementation ignores its signal must not overwrite the new pair.
    finishFirstCourses([makeLessonProject('b')])
    await flushPromises()
    expect(query.data.value?.lessons.map((lesson) => lesson.id)).toEqual(['c'])
  })

  it.each([QueryMode.BackgroundRefresh, QueryMode.Snapshot])(
    'clears the old pair when course identity changes in %s mode',
    async (mode) => {
      queryClient.setDefaultOptions({ queries: { retry: false, gcTime: Infinity } })
      const id = ref('A')
      queryClient.setQueryData(courseKey('A'), makeCourse('A', ['a']))
      queryClient.setQueryData(lessonsKey('A'), [makeLessonProject('a')])
      const query = withQueryClient(queryClient, () => useCourseWithLessons(id, { mode }))
      await flushPromises()
      let fail!: (reason: Error) => void
      apis.getCourse.mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            fail = reject
          })
      )
      apis.listLessons.mockResolvedValue([makeLessonProject('b')])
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

  it('refreshes the shared complete list after a lesson is deleted', async () => {
    let lessons = ['1', '2', '3', '4'].map(makeLessonProject)
    apis.listLessons.mockImplementation(async () => lessons)
    const list = withQueryClient(queryClient, () => useCourseLessons(() => '40'))
    await flushPromises()
    expect(list.data.value).toEqual(lessons)

    const changes = withQueryClient(queryClient, () => useLessonChangesInCourse())
    lessons = lessons.slice(1)
    changes.invalidateLessons()

    await vi.waitFor(() => expect(list.data.value).toEqual(lessons))
  })

  it('keeps private course members out of a guest snapshot when accounts change', async () => {
    const privateLesson = { ...makeLessonProject('private'), visibility: Visibility.Private }
    const owner = makeCourse('40', ['private'])
    const guest = makeCourse('40', [])
    apis.getCourse.mockResolvedValueOnce(owner).mockResolvedValue(guest)
    apis.listLessons.mockResolvedValueOnce([privateLesson]).mockResolvedValue([])
    const query = withQueryClient(queryClient, () => useCourseWithLessons(() => '40', { mode: QueryMode.Snapshot }))
    await flushPromises()
    expect(query.data.value?.lessons).toEqual([privateLesson])
    viewer.value = null
    await flushPromises()
    expect(query.data.value).toEqual({ course: guest, lessons: [] })
  })

  it('returns an empty pair when no course is selected', async () => {
    const query = withQueryClient(queryClient, () => useCourseWithLessons(() => null))
    await flushPromises()

    expect(query.data.value).toEqual({ course: null, lessons: [] })
  })

  it('invalidates both caches for the owner and other viewers when a lesson revision changes', () => {
    const owned = lessonsKey('40')
    const guest = lessonsKey('40', null)
    const guestCourse = courseKey('40', null)
    const ownedCourse = courseKey('40')
    const lesson = makeLessonProject('first')
    queryClient.setQueryData(owned, [lesson])
    queryClient.setQueryData(guest, [lesson])
    queryClient.setQueryData(guestCourse, makeCourse('40', ['first']))
    queryClient.setQueryData(ownedCourse, makeCourse('40', ['first']))
    const changes = withQueryClient(queryClient, useLessonChangesInCourse)
    changes.invalidateLessons()
    expect(queryClient.getQueryState(owned)?.isInvalidated).toBe(true)
    expect(queryClient.getQueryState(ownedCourse)?.isInvalidated).toBe(true)
    expect(queryClient.getQueryState(guest)?.isInvalidated).toBe(true)
    expect(queryClient.getQueryState(guestCourse)?.isInvalidated).toBe(true)
  })
})
