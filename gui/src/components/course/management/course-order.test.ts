import { describe, expect, it } from 'vitest'
import type { Course } from '@/apis/course'
import { createCourseOrderWriter, getNextCourseOrder, planCourseOrder } from './course-order'

function makeCourse(id: string, order: number, kind: Course['kind'] = 'guided') {
  return { id, order, kind, title: `Course ${id}` } as Course
}

function ids(courses: Course[]) {
  return courses.map((s) => s.id)
}

describe('planCourseOrder', () => {
  it('numbers the courses from 1 in their new order, updating only those that change', () => {
    const all = [makeCourse('a', 1), makeCourse('b', 2), makeCourse('c', 3)]

    const { courses, updates } = planCourseOrder(all, [all[0], all[2], all[1]])

    expect(ids(courses)).toEqual(['a', 'c', 'b'])
    expect(courses.map((s) => s.order)).toEqual([1, 2, 3])
    expect(updates).toEqual([
      { id: 'c', order: 2 },
      { id: 'b', order: 3 }
    ])
  })

  it('keeps courses that are not shown in their places', () => {
    const all = [
      makeCourse('g1', 1),
      makeCourse('p1', 2, 'playground'),
      makeCourse('g2', 3),
      makeCourse('p2', 4, 'playground'),
      makeCourse('g3', 5)
    ]
    const shownGuided = [all[4], all[0], all[2]]

    const { courses, updates } = planCourseOrder(all, shownGuided)

    expect(ids(courses)).toEqual(['g3', 'p1', 'g1', 'p2', 'g2'])
    expect(updates).toEqual([
      { id: 'g3', order: 1 },
      { id: 'g1', order: 3 },
      { id: 'g2', order: 5 }
    ])
  })

  it('renumbers orders that repeat or are below 1', () => {
    const all = [makeCourse('a', -1), makeCourse('b', 1), makeCourse('c', 1)]

    const { updates } = planCourseOrder(all, [all[1], all[0], all[2]])

    // "b" already has 1.
    expect(updates).toEqual([
      { id: 'a', order: 2 },
      { id: 'c', order: 3 }
    ])
  })

  it('does not change the given course', () => {
    const all = [makeCourse('a', 1), makeCourse('b', 2)]

    planCourseOrder(all, [all[1], all[0]])

    expect(all.map((s) => s.order)).toEqual([1, 2])
  })

  it('rejects courses missing from the full list', () => {
    const all = [makeCourse('a', 1)]

    expect(() => planCourseOrder(all, [makeCourse('x', 1)])).toThrow()
  })
})

describe('getNextCourseOrder', () => {
  it('comes after every course', () => {
    expect(getNextCourseOrder([makeCourse('a', 3), makeCourse('b', 7), makeCourse('c', -1)])).toBe(8)
  })

  it('is 1 when there are no courses', () => {
    expect(getNextCourseOrder([])).toBe(1)
  })
})

describe('createCourseOrderWriter', () => {
  function deferred() {
    let resolve!: () => void
    let reject!: (e: unknown) => void
    const promise = new Promise<void>((res, rej) => {
      resolve = res
      reject = rej
    })
    return { promise, resolve, reject }
  }

  it('starts the updates of a reorder once those of the one before have settled', async () => {
    const pending = new Map<string, ReturnType<typeof deferred>>()
    const sent: string[] = []
    const write = createCourseOrderWriter((id, order) => {
      const key = `${id}:${order}`
      sent.push(key)
      const d = deferred()
      pending.set(key, d)
      return d.promise
    }, 2)

    const first = write([
      { id: 'a', order: 1 },
      { id: 'b', order: 2 },
      { id: 'c', order: 3 }
    ])
    const second = write([
      { id: 'c', order: 1 },
      { id: 'a', order: 3 }
    ])
    await Promise.resolve()
    expect(sent).toEqual(['a:1', 'b:2'])

    pending.get('a:1')!.resolve()
    await new Promise((r) => setTimeout(r))
    expect(sent).toEqual(['a:1', 'b:2', 'c:3'])
    pending.get('b:2')!.reject(new Error('lost'))
    pending.get('c:3')!.resolve()
    const firstResults = await first
    expect(firstResults.map((r) => r.status)).toEqual(['fulfilled', 'rejected', 'fulfilled'])

    await new Promise((r) => setTimeout(r))
    expect(sent).toEqual(['a:1', 'b:2', 'c:3', 'c:1', 'a:3'])
    pending.get('c:1')!.resolve()
    pending.get('a:3')!.resolve()
    expect((await second).every((r) => r.status === 'fulfilled')).toBe(true)
  })
})
