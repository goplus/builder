import { DefaultException } from '@/utils/exception'
import type { ProjectIdentifier } from '@/utils/project-route'
import type { Course } from '@/apis/course'
import { parseProjectFullName, stringifyProjectFullName } from '@/apis/project'
import type { LessonIdentifier } from './tutorial'

export function requireCourse(course: Course | null): Course {
  if (course == null) {
    throw new DefaultException({
      en: 'open this lesson from its course',
      zh: '请从所属课程打开这节课'
    })
  }
  return course
}

export function assertLessonInCourse(course: Course, project: ProjectIdentifier) {
  if (!course.lessons.includes(stringifyProjectFullName(project.owner, project.name))) {
    throw new DefaultException({
      en: 'This lesson does not belong to the selected course.',
      zh: '这节课不属于所选的课程。'
    })
  }
}

export function getNextLesson(course: Course | null, project: ProjectIdentifier): LessonIdentifier | null {
  if (course == null) return null
  const index = course.lessons.indexOf(stringifyProjectFullName(project.owner, project.name))
  if (index < 0 || index + 1 >= course.lessons.length) return null
  const { owner, project: name } = parseProjectFullName(course.lessons[index + 1])
  return { owner, name, courseID: course.id }
}
