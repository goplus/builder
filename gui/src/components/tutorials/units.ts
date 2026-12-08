import type { LocaleMessage } from '@/utils/i18n'
import type { TutorialCourse } from '@/apis/course-series'
import { stringifyProjectFullName, type ProjectData } from '@/apis/project'

/**
 * A unit of a course series as learners see it. A series not divided into units is seen as one unit without a title,
 * for which no tab or heading is shown.
 */
export type SeriesUnit = {
  id: string | null
  title: string | null
  courses: string[]
}

/** The units learners see, in order: those without courses are left out. */
export function getSeriesUnits(series: TutorialCourse): SeriesUnit[] {
  if (series.units.length === 0) return [{ id: null, title: null, courses: series.courses }]
  return series.units.filter((unit) => unit.courses.length > 0)
}

/** Resolves unit members to accessible projects, retaining their sequence in the series project list. */
export function resolveSeriesUnits(series: TutorialCourse, courses: ProjectData[]) {
  const coursesByFullName = new Map(
    courses.map((course, index) => {
      const fullName = stringifyProjectFullName(course.owner, course.name)
      return [fullName, { course, fullName, sequence: index + 1 }]
    })
  )
  return getSeriesUnits(series).map((unit) => ({
    ...unit,
    courses: unit.courses.flatMap((name) => coursesByFullName.get(name) ?? [])
  }))
}

/** The index of the unit holding the course, or -1 if none does. */
export function findUnitIndexOfCourse(units: SeriesUnit[], courseFullName: string) {
  return units.findIndex((unit) => unit.courses.includes(courseFullName))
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
