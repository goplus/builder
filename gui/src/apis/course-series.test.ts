import { afterEach, describe, expect, it, vi } from 'vitest'
import { client } from './common'
import {
  addCourseSeries,
  deleteCourseSeries,
  getCourseSeries,
  listAllCourseSeriesCourses,
  listCourseSeries,
  listSignedInUserCourseSeries,
  updateCourseSeries,
  type CourseSeries
} from './course-series'

function makeSeries(kind: CourseSeries['kind']): CourseSeries {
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

function makeApiSeries({ courses, units, ...series }: CourseSeries) {
  return { ...series, projects: courses, units: units.map(({ courses, ...unit }) => ({ ...unit, projects: courses })) }
}

describe('Course Series APIs', () => {
  afterEach(() => vi.restoreAllMocks())

  it.each(['guided', 'playground'] as const)(
    'loads a %s series with an encoded ID and ordered project full names',
    async (kind) => {
      const series = makeSeries(kind)
      const get = vi.spyOn(client, 'get').mockResolvedValue(makeApiSeries(series))
      const signal = new AbortController().signal
      await expect(getCourseSeries(series.id, signal)).resolves.toEqual(series)
      expect(get).toHaveBeenCalledWith('/course-project-series/series%2Fa', undefined, { signal })
    }
  )

  it.each([
    { list: listCourseSeries, path: '/course-project-series' },
    { list: listSignedInUserCourseSeries, path: '/user/course-project-series' }
  ])('loads a page from $path with both series kinds', async ({ list, path }) => {
    const result = { total: 10, data: [makeSeries('guided'), makeSeries('playground')] }
    const get = vi.spyOn(client, 'get').mockResolvedValue({ ...result, data: result.data.map(makeApiSeries) })
    const signal = new AbortController().signal
    const params = { pageIndex: 2, pageSize: 2, orderBy: 'order' as const, sortOrder: 'asc' as const }
    await expect(list(params, signal)).resolves.toEqual(result)
    expect(get).toHaveBeenCalledWith(path, params, { signal })
  })

  it('sends ordered projects and units when creating a series', async () => {
    const series = makeSeries('guided')
    const { kind, title, thumbnail, description, courses, order, units } = series
    const response = makeApiSeries(series)
    const post = vi.spyOn(client, 'post').mockResolvedValue(response)
    const signal = new AbortController().signal

    await expect(
      addCourseSeries({ kind, title, thumbnail, description, courses, order, units }, signal)
    ).resolves.toEqual(series)
    expect(post).toHaveBeenCalledWith(
      '/user/course-project-series',
      { kind, title, thumbnail, description, projects: response.projects, order, units: response.units },
      { signal }
    )
  })

  it('updates series metadata without sending membership and preserves an explicit empty order', async () => {
    const series = makeSeries('playground')
    const patch = vi.spyOn(client, 'patch').mockResolvedValue(makeApiSeries(series))
    const path = '/course-project-series/series%2Fa'
    const signal = new AbortController().signal

    await updateCourseSeries(series.id, { title: 'New title' }, signal)
    expect(patch).toHaveBeenLastCalledWith(path, { title: 'New title' }, { signal })
    await updateCourseSeries(series.id, { courses: [], units: [] }, signal)
    expect(patch).toHaveBeenLastCalledWith(path, { projects: [], units: [] }, { signal })
  })

  it('deletes a project-backed series by its encoded ID', async () => {
    const remove = vi.spyOn(client, 'delete').mockResolvedValue(undefined)
    await deleteCourseSeries('series/a')
    expect(remove).toHaveBeenCalledWith('/course-project-series/series%2Fa')
  })

  it('reads visible courses in series order across pages', async () => {
    const get = vi.spyOn(client, 'get')
    get
      .mockResolvedValueOnce({ data: [{ name: 'b' }], total: 2 })
      .mockResolvedValueOnce({ data: [{ name: 'a' }], total: 2 })
    const signal = new AbortController().signal
    expect(await listAllCourseSeriesCourses('series/a', signal)).toEqual([{ name: 'b' }, { name: 'a' }])
    expect(get.mock.calls).toEqual([
      ['/course-project-series/series%2Fa/projects', { pageIndex: 1, pageSize: 100 }, { signal }],
      ['/course-project-series/series%2Fa/projects', { pageIndex: 2, pageSize: 100 }, { signal }]
    ])
  })
})
