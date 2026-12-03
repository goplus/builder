import { getCourseSeries, type CourseSeries } from '@/apis/course-series'
import { parseProjectFullName, stringifyProjectFullName, type ProjectData } from '@/apis/project'
import { cloudHelpers } from '@/models/common/cloud'
import { DefaultException } from '@/utils/exception'

export function assertCourseInSeries(series: CourseSeries | null, project: Pick<ProjectData, 'owner' | 'name'>) {
  if (series != null && !series.courses.includes(stringifyProjectFullName(project.owner, project.name))) {
    throw new DefaultException({
      en: 'This course does not belong to the selected series.',
      zh: '这节课不属于所选的课程系列。'
    })
  }
}

export function getNextSeriesCourse(series: CourseSeries | null, project: Pick<ProjectData, 'owner' | 'name'>) {
  if (series == null) return null
  const index = series.courses.indexOf(stringifyProjectFullName(project.owner, project.name))
  if (index < 0 || index + 1 >= series.courses.length) return null
  const { owner, project: name } = parseProjectFullName(series.courses[index + 1])
  return { owner, name }
}

/** Load the project as a learner and verify the optional series before opening a learning session. */
export async function loadCourseForLearning(owner: string, name: string, seriesID: string | null, signal: AbortSignal) {
  const [course, series] = await Promise.all([
    cloudHelpers.load(owner, name, true, signal),
    seriesID == null ? null : getCourseSeries(seriesID, signal)
  ])
  signal.throwIfAborted()
  assertCourseInSeries(series, course.metadata)
  return { course, series }
}
