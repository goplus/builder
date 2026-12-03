import { client, type ByPage, type PaginationParams } from './common'
import type { ProjectData } from './project'

export type CourseKind = 'guided' | 'playground'

export const courseSeriesTitleMaxLength = 200
export const courseSeriesDescriptionMaxLength = 400
export const courseSeriesUnitTitleMaxLength = 100

/** A unit of a course series: a titled run of its courses. */
export type CourseSeriesUnit = {
  /** Identifier of the unit within its series, chosen by the client that creates the unit */
  id: string
  /** Title of the unit */
  title: string
  /** Course project full names in unit order */
  courses: string[]
}

export type CourseSeries = {
  /** Unique identifier */
  id: string
  /** Username of the course series's owner */
  owner: string
  /** Selects the required project type for courses in this series. */
  kind: CourseKind
  /** Title of the course series */
  title: string
  /** Universal URL of the course series's thumbnail image */
  thumbnail: string
  /** Description of the course series */
  description: string
  /** Course project full names in lesson order, filtered by project visibility on read */
  courses: string[]
  /**
   * Units the series is divided into, empty if it is not. Their project full names, joined in unit order, are `courses`.
   * A divided series takes course order and units together on update.
   */
  units: CourseSeriesUnit[]
  /** Order/priority of the course series for sorting */
  order: number
  createdAt: string
  updatedAt: string
}

/** Get a course series by ID */
export function getCourseSeries(id: string, signal?: AbortSignal) {
  return client.get(`/course-series/${encodeURIComponent(id)}`, undefined, { signal }) as Promise<CourseSeries>
}

export type AddCourseSeriesParams = Pick<
  CourseSeries,
  'kind' | 'title' | 'thumbnail' | 'description' | 'courses' | 'order'
> & {
  units?: CourseSeriesUnit[]
}
/**
 * Omitted fields keep their stored values. Send `courses` whenever updating `units`.
 * If the series already has units, updating `courses` also requires `units`.
 * When `units` is nonempty, concatenating the units' course lists in order must yield `courses`.
 */
export type UpdateCourseSeriesParams = Partial<Pick<CourseSeries, 'title' | 'thumbnail' | 'description' | 'order'>> &
  ({ units?: never; courses?: string[] } | Pick<CourseSeries, 'units' | 'courses'>)

/** Add a new course series */
export function addCourseSeries(params: AddCourseSeriesParams, signal?: AbortSignal) {
  return client.post('/user/course-series', params, { signal }) as Promise<CourseSeries>
}

/** Update an existing course series */
export function updateCourseSeries(id: string, params: UpdateCourseSeriesParams, signal?: AbortSignal) {
  return client.patch(`/course-series/${encodeURIComponent(id)}`, params, { signal }) as Promise<CourseSeries>
}

/** Delete a course series */
export function deleteCourseSeries(id: string) {
  return client.delete(`/course-series/${encodeURIComponent(id)}`) as Promise<void>
}

export type ListCourseSeriesParams = PaginationParams & {
  kind?: CourseKind
  /** Field by which to order the results */
  orderBy?: 'createdAt' | 'updatedAt' | 'order'
  /** Order in which to sort the results */
  sortOrder?: 'asc' | 'desc'
}

export function listCourseSeries(params?: ListCourseSeriesParams, signal?: AbortSignal) {
  return client.get('/course-series', params, { signal }) as Promise<ByPage<CourseSeries>>
}

export function listSignedInUserCourseSeries(params?: ListCourseSeriesParams, signal?: AbortSignal) {
  return client.get('/user/course-series', params, { signal }) as Promise<ByPage<CourseSeries>>
}

/** List the visible courses in lesson order. */
export function listCourseSeriesCourses(id: string, params?: PaginationParams, signal?: AbortSignal) {
  return client.get(`/course-series/${encodeURIComponent(id)}/courses`, params, { signal }) as Promise<
    ByPage<ProjectData>
  >
}

export async function listAllCourseSeriesCourses(id: string, signal?: AbortSignal) {
  const courses: ProjectData[] = []
  for (let pageIndex = 1; ; pageIndex++) {
    const { data, total } = await listCourseSeriesCourses(id, { pageIndex, pageSize: 100 }, signal)
    courses.push(...data)
    if (data.length === 0 || courses.length >= total) return courses
  }
}
