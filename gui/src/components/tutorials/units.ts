import type { LocaleMessage } from '@/utils/i18n'
import type { Course } from '@/apis/course'
import { stringifyProjectFullName, type ProjectRecordData } from '@/apis/project'

/**
 * A unit of a course as learners see it. A course not divided into units is seen as one unit without a title,
 * for which no tab or heading is shown.
 */
export type VisibleCourseUnit = {
  id: string | null
  title: string | null
  lessons: string[]
}

/** The units learners see, in order: those without lessons are left out. */
export function getCourseUnits(course: Course): VisibleCourseUnit[] {
  if (course.units.length === 0) return [{ id: null, title: null, lessons: course.lessons }]
  return course.units.filter((unit) => unit.lessons.length > 0)
}

/** Resolves unit members to accessible projects, retaining their sequence in the course project list. */
export function resolveCourseUnits(course: Course, lessons: ProjectRecordData[]) {
  const lessonsByFullName = new Map(
    lessons.map((lesson, index) => {
      const fullName = stringifyProjectFullName(lesson.owner, lesson.name)
      return [fullName, { lesson, fullName, sequence: index + 1 }]
    })
  )
  return getCourseUnits(course).map((unit) => ({
    ...unit,
    lessons: unit.lessons.flatMap((name) => lessonsByFullName.get(name) ?? [])
  }))
}

/** The index of the unit holding the lesson, or -1 if none does. */
export function findUnitIndexOfLesson(units: VisibleCourseUnit[], lessonFullName: string) {
  return units.findIndex((unit) => unit.lessons.includes(lessonFullName))
}

const chineseDigits = '零一二三四五六七八九'

/** The Chinese numeral for `n` from 1 to 99, and Arabic digits for any other `n`. */
export function toChineseNumeral(n: number) {
  if (!Number.isInteger(n) || n < 1 || n > 99) return String(n)
  const tens = Math.floor(n / 10)
  const ones = n % 10
  if (tens === 0) return chineseDigits[ones]
  return (tens === 1 ? '' : chineseDigits[tens]) + '十' + (ones === 0 ? '' : chineseDigits[ones])
}

/** The tab label of the unit at `index`, such as "Unit 1". */
export function getUnitLabel(index: number): LocaleMessage {
  return { en: `Unit ${index + 1}`, zh: `单元${toChineseNumeral(index + 1)}` }
}

/** The heading of the unit at `index`: its title, numbered. */
export function getUnitHeading(index: number, title: string): LocaleMessage {
  const label = getUnitLabel(index)
  return { en: `${label.en}: ${title}`, zh: `${label.zh}、${title}` }
}
