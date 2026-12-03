export type CourseKind = "guided" | "playground";

export type CourseSeries = {
  id: string;
  owner: string;
  kind: CourseKind;
  title: string;
  thumbnail: string;
  description: string;
  /** Project full names in lesson order, such as `curator/first-flight`. */
  courses: string[];
  /**
   * Units the series is divided into, empty if it is not. Their course project full names,
   * joined in unit order, are `courses`.
   */
  units: CourseSeriesUnit[];
  order: number;
  createdAt: string;
  updatedAt: string;
};

/** A unit of a course series: a titled run of its courses. */
export type CourseSeriesUnit = {
  /** Identifier of the unit within its series, chosen by the client that creates it. */
  id: string;
  title: string;
  /** Project full names in unit order. */
  courses: string[];
};

export type AddCourseSeriesParams = Pick<
  CourseSeries,
  "kind" | "title" | "thumbnail" | "description" | "courses" | "order"
> & { units?: CourseSeriesUnit[] };
/** A series that already has units requires both fields when updating its courses. */
export type UpdateCourseSeriesParams = Partial<
  Pick<CourseSeries, "title" | "thumbnail" | "description" | "order">
> &
  (
    | { courses?: string[]; units?: never }
    | Pick<CourseSeries, "courses" | "units">
  );

export type ListCourseSeriesParams = {
  kind?: CourseKind;
  pageIndex: number;
  pageSize: number;
  orderBy?: "createdAt" | "updatedAt" | "order";
  sortOrder?: "asc" | "desc";
};

export type ByPage<T> = {
  total: number;
  data: T[];
};

/** Series APIs return the standard Project representation defined in OpenAPI. */
export interface CourseApis<Project> {
  /** `GET /course-series/{courseSeriesID}` */
  getCourseSeries(id: string, signal?: AbortSignal): Promise<CourseSeries>;

  /** `GET /course-series/{courseSeriesID}/courses` */
  listCourseSeriesCourses(
    id: string,
    params?: { pageIndex?: number; pageSize?: number },
    signal?: AbortSignal,
  ): Promise<ByPage<Project>>;

  /** `GET /course-series` */
  listCourseSeries(
    params: ListCourseSeriesParams,
    signal?: AbortSignal,
  ): Promise<ByPage<CourseSeries>>;

  /** `GET /user/course-series` */
  listSignedInUserCourseSeries(
    params: ListCourseSeriesParams,
    signal?: AbortSignal,
  ): Promise<ByPage<CourseSeries>>;

  /** `POST /user/course-series` */
  addCourseSeries(
    params: AddCourseSeriesParams,
    signal?: AbortSignal,
  ): Promise<CourseSeries>;

  /** `PATCH /course-series/{courseSeriesID}` */
  updateCourseSeries(
    id: string,
    params: UpdateCourseSeriesParams,
    signal?: AbortSignal,
  ): Promise<CourseSeries>;

  /** `DELETE /course-series/{courseSeriesID}` */
  deleteCourseSeries(id: string, signal?: AbortSignal): Promise<void>;
}
