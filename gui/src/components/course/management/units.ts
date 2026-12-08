/**
 * Edits to the units of a course series. Units are contiguous runs of the series' courses: every course is in exactly
 * one unit, and the courses of the units, joined in unit order, are the series' courses in order. Each edit here keeps
 * it so, and returns the units to write, leaving the given ones as they are.
 */

import { nanoid } from 'nanoid'

import type { TutorialCourseUnit } from '@/apis/course-series'

/** Removing the last unit preserves the course order shown before the edit. */
export function toUnitsParams(units: TutorialCourseUnit[], previousUnits: TutorialCourseUnit[]) {
  const orderedUnits = units.length === 0 ? previousUnits : units
  return { units, courses: orderedUnits.flatMap((unit) => unit.courses) }
}

/** An item of the list that shows the units in order, each as its header followed by its courses. */
export type UnitListItem = { type: 'unit'; unitIndex: number } | { type: 'course'; courseFullName: string }

export function toUnitList(units: TutorialCourseUnit[]): UnitListItem[] {
  return units.flatMap((unit, unitIndex) => [
    { type: 'unit' as const, unitIndex },
    ...unit.courses.map((courseFullName) => ({ type: 'course' as const, courseFullName }))
  ])
}

/**
 * Move the course at `oldIndex` of the unit list to `newIndex`. A course belongs to the unit whose header comes before
 * it; one put before every header goes to the first unit.
 */
export function moveCourseInUnitList(units: TutorialCourseUnit[], oldIndex: number, newIndex: number) {
  const list = toUnitList(units)
  const [moved] = list.splice(oldIndex, 1)
  if (moved?.type !== 'course') throw new Error(`no course at ${oldIndex} of the unit list`)
  list.splice(newIndex, 0, moved)
  const result = units.map((unit) => ({ ...unit, courses: [] as string[] }))
  const leading: string[] = []
  let current: string[] = leading
  for (const item of list) {
    if (item.type === 'unit') current = result[item.unitIndex].courses
    else current.push(item.courseFullName)
  }
  if (result.length > 0) result[0].courses.unshift(...leading)
  return result
}

/** Move a course to the end of the unit at `unitIndex`. */
export function moveCourseToUnit(units: TutorialCourseUnit[], courseFullName: string, unitIndex: number) {
  return units.map((unit, index) => {
    const courses = unit.courses.filter((fullName) => fullName !== courseFullName)
    return { ...unit, courses: index === unitIndex ? [...courses, courseFullName] : courses }
  })
}

/** Split the unit holding the course: the course and those after it in the unit become a new unit, right after. */
export function splitUnitAt(units: TutorialCourseUnit[], courseFullName: string, title: string) {
  return units.flatMap((unit) => {
    const index = unit.courses.indexOf(courseFullName)
    if (index < 0) return [unit]
    return [
      { ...unit, courses: unit.courses.slice(0, index) },
      { id: nanoid(), title, courses: unit.courses.slice(index) }
    ]
  })
}

/**
 * Add a unit with `title`. The first unit of a series holds all its courses, `courses`; a later one is added empty,
 * at the end.
 */
export function addUnit(units: TutorialCourseUnit[], title: string, courses: string[]) {
  if (units.length === 0) return [{ id: nanoid(), title, courses }]
  return [...units, { id: nanoid(), title, courses: [] }]
}

/**
 * The index of the unit that the courses of the unit at `unitIndex` join when it is removed: the unit before it, or the
 * one after it for the first unit. It is `null` for the only unit, whose removal leaves the series undivided.
 */
export function getRemovalTargetIndex(units: TutorialCourseUnit[], unitIndex: number) {
  if (units.length <= 1) return null
  return unitIndex === 0 ? 1 : unitIndex - 1
}

/** Remove the unit at `unitIndex`. Its courses join the unit `getRemovalTargetIndex` gives, and keep their order. */
export function removeUnit(units: TutorialCourseUnit[], unitIndex: number) {
  const intoIndex = getRemovalTargetIndex(units, unitIndex)
  if (intoIndex == null) return []
  const { courses } = units[unitIndex]
  return units.flatMap((unit, index) => {
    if (index === unitIndex) return []
    if (index !== intoIndex) return [unit]
    return [
      {
        ...unit,
        courses: intoIndex < unitIndex ? [...unit.courses, ...courses] : [...courses, ...unit.courses]
      }
    ]
  })
}

/** Move the unit at `unitIndex`, with its courses, `offset` places later (or earlier, if negative). */
export function moveUnit(units: TutorialCourseUnit[], unitIndex: number, offset: number) {
  const newIndex = unitIndex + offset
  if (newIndex < 0 || newIndex >= units.length) return units
  const moved = [...units]
  const [unit] = moved.splice(unitIndex, 1)
  moved.splice(newIndex, 0, unit)
  return moved
}

export function renameUnit(units: TutorialCourseUnit[], unitIndex: number, title: string) {
  return units.map((unit, index) => (index === unitIndex ? { ...unit, title } : unit))
}
