import { client, type ByPage, type PaginationParams } from './common'
import type { ProjectData } from './project'

export type CourseKind = 'guided' | 'playground'

export const courseSeriesTitleMaxLength = 200
export const courseSeriesDescriptionMaxLength = 400
export const courseSeriesUnitTitleMaxLength = 100

/** A unit of a tutorial course: a titled group of its lessons. */
export type TutorialCourseUnit = {
  /** Identifier of the unit within its course, chosen by the client that creates the unit */
  id: string
  /** Title of the unit */
  title: string
  /** Lesson project full names in unit order */
  courses: string[]
}

export type TutorialCourse = {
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
  courses: string[]
  /**
   * Units the course is divided into, empty if it is not. Their lesson project full names, joined in unit order, are `courses`.
   * A divided course takes lesson order and units together on update.
   */
  units: TutorialCourseUnit[]
  /** Order/priority of the tutorial course for sorting */
  order: number
  createdAt: string
  updatedAt: string
}

type TutorialCourseUnitResponse = Omit<TutorialCourseUnit, 'courses'> & { lessons: string[] }
type TutorialCourseResponse = Omit<TutorialCourse, 'courses' | 'units'> & {
  lessons: string[]
  units: TutorialCourseUnitResponse[]
}

function fromTutorialCourse(response: unknown): TutorialCourse {
  const { lessons, units, ...series } = response as TutorialCourseResponse
  return { ...series, courses: lessons, units: units.map(({ lessons, ...unit }) => ({ ...unit, courses: lessons })) }
}

function toTutorialCourseParams({ courses, units, ...params }: AddTutorialCourseParams | UpdateTutorialCourseParams) {
  return {
    ...params,
    lessons: courses,
    units: units?.map(({ courses, ...unit }) => ({ ...unit, lessons: courses }))
  }
}

function fromTutorialCoursePage(response: unknown): ByPage<TutorialCourse> {
  const { total, data } = response as ByPage<TutorialCourseResponse>
  return { total, data: data.map(fromTutorialCourse) }
}

/** Get a tutorial course by ID */
export function getTutorialCourse(id: string, signal?: AbortSignal) {
  return client.get(`/tutorials/courses/${encodeURIComponent(id)}`, undefined, { signal }).then(fromTutorialCourse)
}

export type AddTutorialCourseParams = Pick<
  TutorialCourse,
  'kind' | 'title' | 'thumbnail' | 'description' | 'courses' | 'order'
> & {
  units?: TutorialCourseUnit[]
}
/**
 * Omitted fields keep their stored values. Send `courses` whenever updating `units`.
 * If the series already has units, updating `courses` also requires `units`.
 * When `units` is nonempty, concatenating the units' course lists in order must yield `courses`.
 */
export type UpdateTutorialCourseParams = Partial<
  Pick<TutorialCourse, 'title' | 'thumbnail' | 'description' | 'order'>
> &
  ({ units?: never; courses?: string[] } | Pick<TutorialCourse, 'units' | 'courses'>)

/** Add a new tutorial course */
export function addTutorialCourse(params: AddTutorialCourseParams, signal?: AbortSignal) {
  return client.post('/tutorials/user/courses', toTutorialCourseParams(params), { signal }).then(fromTutorialCourse)
}

/** Update an existing tutorial course */
export function updateTutorialCourse(id: string, params: UpdateTutorialCourseParams, signal?: AbortSignal) {
  return client
    .patch(`/tutorials/courses/${encodeURIComponent(id)}`, toTutorialCourseParams(params), { signal })
    .then(fromTutorialCourse)
}

/** Delete a tutorial course */
export function deleteTutorialCourse(id: string) {
  return client.delete(`/tutorials/courses/${encodeURIComponent(id)}`) as Promise<void>
}

export type ListTutorialCoursesParams = PaginationParams & {
  kind?: CourseKind
  /** Field by which to order the results */
  orderBy?: 'createdAt' | 'updatedAt' | 'order'
  /** Order in which to sort the results */
  sortOrder?: 'asc' | 'desc'
}

export function listTutorialCourses(params?: ListTutorialCoursesParams, signal?: AbortSignal) {
  return client.get('/tutorials/courses', params, { signal }).then(fromTutorialCoursePage)
}

export function listSignedInUserTutorialCourses(params?: ListTutorialCoursesParams, signal?: AbortSignal) {
  return client.get('/tutorials/user/courses', params, { signal }).then(fromTutorialCoursePage)
}

/** List the visible lesson projects in course order. */
export function listTutorialCourseLessons(id: string, params?: PaginationParams, signal?: AbortSignal) {
  return client.get(`/tutorials/courses/${encodeURIComponent(id)}/lessons`, params, { signal }) as Promise<
    ByPage<ProjectData>
  >
}

export async function listAllTutorialCourseLessons(id: string, signal?: AbortSignal) {
  const courses: ProjectData[] = []
  for (let pageIndex = 1; ; pageIndex++) {
    const { data, total } = await listTutorialCourseLessons(id, { pageIndex, pageSize: 100 }, signal)
    courses.push(...data)
    if (data.length === 0 || courses.length >= total) return courses
  }
}
