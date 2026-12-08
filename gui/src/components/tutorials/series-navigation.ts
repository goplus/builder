import { DefaultException } from '@/utils/exception'
import type { ProjectIdentifier } from '@/utils/project-route'
import type { TutorialCourse } from '@/apis/course-series'
import { parseProjectFullName, stringifyProjectFullName } from '@/apis/project'
import type { LessonIdentifier } from './tutorial'

export function requireCourseSeries(series: TutorialCourse | null): TutorialCourse {
  if (series == null) {
    throw new DefaultException({
      en: 'open this course from its course series',
      zh: '请从课程系列打开这节课'
    })
  }
  return series
}

export function assertCourseInSeries(series: TutorialCourse, project: ProjectIdentifier) {
  if (!series.courses.includes(stringifyProjectFullName(project.owner, project.name))) {
    throw new DefaultException({
      en: 'This course does not belong to the selected series.',
      zh: '这节课不属于所选的课程系列。'
    })
  }
}

export function getNextSeriesCourse(
  series: TutorialCourse | null,
  project: ProjectIdentifier
): LessonIdentifier | null {
  if (series == null) return null
  const index = series.courses.indexOf(stringifyProjectFullName(project.owner, project.name))
  if (index < 0 || index + 1 >= series.courses.length) return null
  const { owner, project: name } = parseProjectFullName(series.courses[index + 1])
  return { owner, name, courseID: series.id }
}
