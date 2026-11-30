import { getCourseSeries, type CourseSeries, type CourseSeriesDetail } from '@/apis/course-series'
import { cloudHelpers } from '@/models/common/cloud'
import { DefaultException } from '@/utils/exception'

export function assertCourseInSeries(series: CourseSeries | null, projectID: string) {
  if (series != null && !series.courseIDs.includes(projectID)) {
    throw new DefaultException({
      en: 'This course does not belong to the selected series.',
      zh: '这节课不属于所选的课程系列。'
    })
  }
}

export function getNextSeriesCourse(series: CourseSeriesDetail | null, projectID: string) {
  if (series == null) return null
  const index = series.courses.findIndex((course) => course.id === projectID)
  return index < 0 ? null : series.courses[index + 1] ?? null
}

/** Load the project as a learner and verify the optional series before opening a learning session. */
export async function loadCourseForLearning(owner: string, name: string, seriesID: string | null, signal: AbortSignal) {
  const [course, series] = await Promise.all([
    cloudHelpers.load(owner, name, true, signal),
    seriesID == null ? null : getCourseSeries(seriesID, signal)
  ])
  signal.throwIfAborted()
  assertCourseInSeries(series, course.metadata.id)
  return { course, series }
}
