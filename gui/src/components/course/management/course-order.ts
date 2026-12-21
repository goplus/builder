import { ConcurrencyLimitController } from '@/utils/concurrency-limit'
import type { Course } from '@/apis/course'
import { placeReordered } from './list-view'

export type CourseOrderUpdate = {
  id: string
  order: number
}

/**
 * Reorder `all` (all of the author’s courses, in their current order) so that the course shown take the places the shown
 * ones had, in the order of `reorderedShown`; courses not shown keep their places. The courses are then numbered from 1,
 * and `updates` holds only the course whose `order` changes.
 *
 * `order` is shared with the courses of other authors, which learners see among these; renumbering moves these courses
 * relative to them.
 */
export function planCourseOrder(all: Course[], reorderedShown: Course[]) {
  const next = placeReordered(all, reorderedShown, (course) => course.id)

  const updates: CourseOrderUpdate[] = []
  const courses = next.map((s, index) => {
    const order = index + 1
    if (s.order === order) return s
    updates.push({ id: s.id, order })
    return { ...s, order }
  })
  return { courses, updates }
}

/** The `order` for a new course, which comes after all of the author's courses. */
export function getNextCourseOrder(all: Course[]) {
  return all.reduce((max, course) => Math.max(max, course.order), 0) + 1
}

/**
 * Write the updates of each reorder, a few at a time, once those of the reorder before it have settled, so that an
 * update left over from one reorder never lands after a later one's. A write resolves to how each update went.
 */
export function createCourseOrderWriter(
  update: (id: string, order: number) => Promise<unknown>,
  /** How many updates of a reorder are sent at a time. */
  concurrency: number
) {
  const reorders = new ConcurrencyLimitController(1)
  return (updates: CourseOrderUpdate[]) =>
    reorders.run(() => {
      const limit = new ConcurrencyLimitController(concurrency)
      return Promise.allSettled(updates.map(({ id, order }) => limit.run(() => update(id, order))))
    })
}
