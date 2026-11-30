import type { FileCollection } from "./base";

export type CourseKind = "guided" | "playground";

export type CourseSeriesProject = {
  id: string;
  owner: string;
  name: string;
  type: "guided-course" | "playground-course";
  displayName: string;
  thumbnail: string;
  createdAt: string;
  updatedAt: string;
};

/** Current unsaved Playground project content used to generate its Copilot context. */
export type GeneratePlaygroundCourseCopilotContextParams = {
  title: string;
  thumbnail: string;
  content: FileCollection;
};

export type GeneratePlaygroundCourseCopilotContextResult = {
  copilotContext: string;
};

export type CourseSeries = {
  id: string;
  owner: string;
  kind: CourseKind;
  title: string;
  thumbnail: string;
  description: string;
  courseIDs: string[];
  /**
   * Units the series is divided into, empty if it is not. Their course IDs,
   * joined in unit order, are `courseIDs`.
   */
  units: CourseSeriesUnit[];
  order: number;
  createdAt: string;
  updatedAt: string;
};

export type CourseSeriesDetail = CourseSeries & {
  courses: CourseSeriesProject[];
};

/** A unit of a course series: a titled run of its courses. */
export type CourseSeriesUnit = {
  /** Identifier of the unit within its series, chosen by the client that creates it. */
  id: string;
  title: string;
  courseIDs: string[];
};

export type AddCourseSeriesParams = Pick<
  CourseSeries,
  "kind" | "title" | "thumbnail" | "description" | "courseIDs" | "order"
> & { units?: CourseSeriesUnit[] };
export type UpdateCourseSeriesParams = Partial<
  Pick<
    CourseSeries,
    "title" | "thumbnail" | "description" | "courseIDs" | "order"
  > & {
    /**
     * Replaces the units. While the series is divided into units, their courses joined in unit order must be its
     * courses, whether given in `courseIDs` or kept.
     */
    units: CourseSeriesUnit[];
  }
>;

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

/** HTTP APIs provided by builder-backend for course series and Playground Copilot context. */
export interface CourseApis {
  /** `POST /user/courses/playground/copilot-context`. Generates an editable context. */
  generatePlaygroundCourseCopilotContext(
    params: GeneratePlaygroundCourseCopilotContextParams,
    signal?: AbortSignal,
  ): Promise<GeneratePlaygroundCourseCopilotContextResult>;

  /** `GET /course-series/{courseSeriesID}` */
  getCourseSeries(id: string, signal?: AbortSignal): Promise<CourseSeriesDetail>;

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
