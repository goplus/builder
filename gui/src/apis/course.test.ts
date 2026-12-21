import { afterEach, describe, expect, it, vi } from 'vitest'
import { client } from './common'
import {
  addCourse,
  deleteCourse,
  getCourse,
  listAllCourseLessons,
  listCourses,
  listSignedInUserCourses,
  updateCourse,
  type Course
} from './course'

function makeCourse(kind: Course['kind']): Course {
  return {
    id: 'course/a',
    owner: 'teacher',
    kind,
    title: 'Tutorials',
    thumbnail: '',
    description: 'Practice lessons',
    lessons: ['teacher/course-2', 'teacher/course-1'],
    units: [{ id: 'unit-a', title: 'First unit', lessons: ['teacher/course-2', 'teacher/course-1'] }],
    order: 1,
    createdAt: '2026-10-13T00:00:00Z',
    updatedAt: '2026-10-13T00:00:00Z'
  }
}

describe('Tutorial Course APIs', () => {
  afterEach(() => vi.restoreAllMocks())

  it.each(['guided', 'playground'] as const)(
    'loads a %s course with an encoded ID and ordered lesson project full names',
    async (kind) => {
      const course = makeCourse(kind)
      const get = vi.spyOn(client, 'get').mockResolvedValue(course)
      const signal = new AbortController().signal
      await expect(getCourse(course.id, signal)).resolves.toEqual(course)
      expect(get).toHaveBeenCalledWith('/tutorials/courses/course%2Fa', undefined, { signal })
    }
  )

  it.each([
    { list: listCourses, path: '/tutorials/courses' },
    { list: listSignedInUserCourses, path: '/tutorials/user/courses' }
  ])('loads a page from $path with both course kinds', async ({ list, path }) => {
    const result = { total: 10, data: [makeCourse('guided'), makeCourse('playground')] }
    const get = vi.spyOn(client, 'get').mockResolvedValue(result)
    const signal = new AbortController().signal
    const params = { pageIndex: 2, pageSize: 2, orderBy: 'order' as const, sortOrder: 'asc' as const }
    await expect(list(params, signal)).resolves.toEqual(result)
    expect(get).toHaveBeenCalledWith(path, params, { signal })
  })

  it('sends ordered lessons and units when creating a course', async () => {
    const course = makeCourse('guided')
    const { kind, title, thumbnail, description, lessons, order, units } = course
    const post = vi.spyOn(client, 'post').mockResolvedValue(course)
    const signal = new AbortController().signal

    await expect(addCourse({ kind, title, thumbnail, description, lessons, order, units }, signal)).resolves.toEqual(
      course
    )
    expect(post).toHaveBeenCalledWith(
      '/tutorials/user/courses',
      { kind, title, thumbnail, description, lessons, order, units },
      { signal }
    )
  })

  it('updates course metadata without sending membership and preserves an explicit empty order', async () => {
    const course = makeCourse('playground')
    const patch = vi.spyOn(client, 'patch').mockResolvedValue(course)
    const path = '/tutorials/courses/course%2Fa'
    const signal = new AbortController().signal

    await updateCourse(course.id, { title: 'New title' }, signal)
    expect(patch).toHaveBeenLastCalledWith(path, { title: 'New title' }, { signal })
    await updateCourse(course.id, { lessons: [], units: [] }, signal)
    expect(patch).toHaveBeenLastCalledWith(path, { lessons: [], units: [] }, { signal })
  })

  it('deletes a project-backed course by its encoded ID', async () => {
    const remove = vi.spyOn(client, 'delete').mockResolvedValue(undefined)
    await deleteCourse('course/a')
    expect(remove).toHaveBeenCalledWith('/tutorials/courses/course%2Fa')
  })

  it('reads visible lessons in course order across pages', async () => {
    const get = vi.spyOn(client, 'get')
    get
      .mockResolvedValueOnce({ data: [{ name: 'b' }], total: 2 })
      .mockResolvedValueOnce({ data: [{ name: 'a' }], total: 2 })
    const signal = new AbortController().signal
    expect(await listAllCourseLessons('course/a', signal)).toEqual([{ name: 'b' }, { name: 'a' }])
    expect(get.mock.calls).toEqual([
      ['/tutorials/courses/course%2Fa/lessons', { pageIndex: 1, pageSize: 100 }, { signal }],
      ['/tutorials/courses/course%2Fa/lessons', { pageIndex: 2, pageSize: 100 }, { signal }]
    ])
  })
})
