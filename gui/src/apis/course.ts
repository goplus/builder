import { client, type ByPage, type PaginationParams } from './common'
import type { ProjectRecordData } from './project'

export type CourseKind = 'guided' | 'playground'

export const courseTitleMaxLength = 200
export const courseDescriptionMaxLength = 400
export const courseUnitTitleMaxLength = 100

/** A unit of a tutorial course: a titled group of its lessons. */
export type CourseUnit = {
  /** Identifier of the unit within its course, chosen by the client that creates the unit */
  id: string
  /** Title of the unit */
  title: string
  /** Lesson project full names in unit order */
  lessons: string[]
}

export type Course = {
  /** Unique identifier */
  id: string
  /** Username of the tutorial course's owner */
  owner: string
  /** Selects the required project type for lessons in this course. */
  kind: CourseKind
  /** Title of the tutorial course */
  title: string
  /** Universal URL of the tutorial course's thumbnail image */
  thumbnail: string
  /** Description of the tutorial course */
  description: string
  /** Lesson project full names in lesson order, filtered by project visibility on read */
  lessons: string[]
  /**
   * Units the course is divided into, empty if it is not. Their lesson project full names, joined in unit order, are `lessons`.
   * A divided course takes lesson order and units together on update.
   */
  units: CourseUnit[]
  /** Order/priority of the tutorial course for sorting */
  order: number
  createdAt: string
  updatedAt: string
}

/** Get a tutorial course by ID */
export function getCourse(id: string, signal?: AbortSignal) {
  return client.get(`/tutorials/courses/${encodeURIComponent(id)}`, undefined, { signal }) as Promise<Course>
}

export type AddCourseParams = Pick<Course, 'kind' | 'title' | 'thumbnail' | 'description' | 'lessons' | 'order'> & {
  units?: CourseUnit[]
}
/**
 * Omitted fields keep their stored values. Send `lessons` whenever updating `units`.
 * If the course already has units, updating `lessons` also requires `units`.
 * When `units` is nonempty, concatenating the units' lesson lists in order must yield `lessons`.
 */
export type UpdateCourseParams = Partial<Pick<Course, 'title' | 'thumbnail' | 'description' | 'order'>> &
  ({ units?: never; lessons?: string[] } | Pick<Course, 'units' | 'lessons'>)

/** Add a new tutorial course */
export function addCourse(params: AddCourseParams, signal?: AbortSignal) {
  return client.post('/tutorials/user/courses', params, { signal }) as Promise<Course>
}

/** Update an existing tutorial course */
export function updateCourse(id: string, params: UpdateCourseParams, signal?: AbortSignal) {
  return client.patch(`/tutorials/courses/${encodeURIComponent(id)}`, params, { signal }) as Promise<Course>
}

/** Delete a tutorial course */
export function deleteCourse(id: string) {
  return client.delete(`/tutorials/courses/${encodeURIComponent(id)}`) as Promise<void>
}

export type ListCoursesParams = PaginationParams & {
  kind?: CourseKind
  /** Field by which to order the results */
  orderBy?: 'createdAt' | 'updatedAt' | 'order'
  /** Order in which to sort the results */
  sortOrder?: 'asc' | 'desc'
}

export function listCourses(params?: ListCoursesParams, signal?: AbortSignal) {
  return client.get('/tutorials/courses', params, { signal }) as Promise<ByPage<Course>>
}

export function listSignedInUserCourses(params?: ListCoursesParams, signal?: AbortSignal) {
  return client.get('/tutorials/user/courses', params, { signal }) as Promise<ByPage<Course>>
}

/** List the visible lesson projects in course order. */
export function listCourseLessons(id: string, params?: PaginationParams, signal?: AbortSignal) {
  return client.get(`/tutorials/courses/${encodeURIComponent(id)}/lessons`, params, { signal }) as Promise<
    ByPage<ProjectRecordData>
  >
}

export async function listAllCourseLessons(id: string, signal?: AbortSignal) {
  const lessons: ProjectRecordData[] = []
  for (let pageIndex = 1; ; pageIndex++) {
    const { data, total } = await listCourseLessons(id, { pageIndex, pageSize: 100 }, signal)
    lessons.push(...data)
    if (data.length === 0 || lessons.length >= total) return lessons
  }
}
