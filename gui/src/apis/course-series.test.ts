import { afterEach, describe, expect, it, vi } from 'vitest'
import { client } from './common'
import {
  addTutorialCourse,
  deleteTutorialCourse,
  getTutorialCourse,
  listAllTutorialCourseLessons,
  listTutorialCourses,
  listSignedInUserTutorialCourses,
  updateTutorialCourse,
  type TutorialCourse
} from './course-series'

function makeSeries(kind: TutorialCourse['kind']): TutorialCourse {
  return {
    id: 'series/a',
    owner: 'teacher',
    kind,
    title: 'Tutorials',
    thumbnail: '',
    description: 'Practice courses',
    courses: ['teacher/course-2', 'teacher/course-1'],
    units: [{ id: 'unit-a', title: 'First unit', courses: ['teacher/course-2', 'teacher/course-1'] }],
    order: 1,
    createdAt: '2026-10-13T00:00:00Z',
    updatedAt: '2026-10-13T00:00:00Z'
  }
}

function makeApiSeries({ courses, units, ...series }: TutorialCourse) {
  return { ...series, lessons: courses, units: units.map(({ courses, ...unit }) => ({ ...unit, lessons: courses })) }
}

describe('Course Series APIs', () => {
  afterEach(() => vi.restoreAllMocks())

  it.each(['guided', 'playground'] as const)(
    'loads a %s series with an encoded ID and ordered lesson project full names',
    async (kind) => {
      const series = makeSeries(kind)
      const get = vi.spyOn(client, 'get').mockResolvedValue(makeApiSeries(series))
      const signal = new AbortController().signal
      await expect(getTutorialCourse(series.id, signal)).resolves.toEqual(series)
      expect(get).toHaveBeenCalledWith('/tutorials/courses/series%2Fa', undefined, { signal })
    }
  )

  it.each([
    { list: listTutorialCourses, path: '/tutorials/courses' },
    { list: listSignedInUserTutorialCourses, path: '/tutorials/user/courses' }
  ])('loads a page from $path with both series kinds', async ({ list, path }) => {
    const result = { total: 10, data: [makeSeries('guided'), makeSeries('playground')] }
    const get = vi.spyOn(client, 'get').mockResolvedValue({ ...result, data: result.data.map(makeApiSeries) })
    const signal = new AbortController().signal
    const params = { pageIndex: 2, pageSize: 2, orderBy: 'order' as const, sortOrder: 'asc' as const }
    await expect(list(params, signal)).resolves.toEqual(result)
    expect(get).toHaveBeenCalledWith(path, params, { signal })
  })

  it('sends ordered lessons and units when creating a series', async () => {
    const series = makeSeries('guided')
    const { kind, title, thumbnail, description, courses, order, units } = series
    const response = makeApiSeries(series)
    const post = vi.spyOn(client, 'post').mockResolvedValue(response)
    const signal = new AbortController().signal

    await expect(
      addTutorialCourse({ kind, title, thumbnail, description, courses, order, units }, signal)
    ).resolves.toEqual(series)
    expect(post).toHaveBeenCalledWith(
      '/tutorials/user/courses',
      { kind, title, thumbnail, description, lessons: response.lessons, order, units: response.units },
      { signal }
    )
  })

  it('updates series metadata without sending membership and preserves an explicit empty order', async () => {
    const series = makeSeries('playground')
    const patch = vi.spyOn(client, 'patch').mockResolvedValue(makeApiSeries(series))
    const path = '/tutorials/courses/series%2Fa'
    const signal = new AbortController().signal

    await updateTutorialCourse(series.id, { title: 'New title' }, signal)
    expect(patch).toHaveBeenLastCalledWith(path, { title: 'New title' }, { signal })
    await updateTutorialCourse(series.id, { courses: [], units: [] }, signal)
    expect(patch).toHaveBeenLastCalledWith(path, { lessons: [], units: [] }, { signal })
  })

  it('deletes a project-backed series by its encoded ID', async () => {
    const remove = vi.spyOn(client, 'delete').mockResolvedValue(undefined)
    await deleteTutorialCourse('series/a')
    expect(remove).toHaveBeenCalledWith('/tutorials/courses/series%2Fa')
  })

  it('reads visible courses in series order across pages', async () => {
    const get = vi.spyOn(client, 'get')
    get
      .mockResolvedValueOnce({ data: [{ name: 'b' }], total: 2 })
      .mockResolvedValueOnce({ data: [{ name: 'a' }], total: 2 })
    const signal = new AbortController().signal
    expect(await listAllTutorialCourseLessons('series/a', signal)).toEqual([{ name: 'b' }, { name: 'a' }])
    expect(get.mock.calls).toEqual([
      ['/tutorials/courses/series%2Fa/lessons', { pageIndex: 1, pageSize: 100 }, { signal }],
      ['/tutorials/courses/series%2Fa/lessons', { pageIndex: 2, pageSize: 100 }, { signal }]
    ])
  })
})
