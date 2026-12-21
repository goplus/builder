/**
 * Edits to the units of a course. Units are contiguous runs of the course's lessons: every lesson is in exactly
 * one unit, and the lessons of the units, joined in unit order, are the course's lessons in order. Each edit here keeps
 * it so, and returns the units to write, leaving the given ones as they are.
 */

import { nanoid } from 'nanoid'

import type { CourseUnit } from '@/apis/course'

/** Removing the last unit preserves the lesson order shown before the edit. */
export function toUnitsParams(units: CourseUnit[], previousUnits: CourseUnit[]) {
  const orderedUnits = units.length === 0 ? previousUnits : units
  return { units, lessons: orderedUnits.flatMap((unit) => unit.lessons) }
}

/** An item of the list that shows the units in order, each as its header followed by its lessons. */
export type UnitListItem = { type: 'unit'; unitIndex: number } | { type: 'lesson'; lessonFullName: string }

export function toUnitList(units: CourseUnit[]): UnitListItem[] {
  return units.flatMap((unit, unitIndex) => [
    { type: 'unit' as const, unitIndex },
    ...unit.lessons.map((lessonFullName) => ({ type: 'lesson' as const, lessonFullName }))
  ])
}

/**
 * Move the lesson at `oldIndex` of the unit list to `newIndex`. A lesson belongs to the unit whose header comes before
 * it; one put before every header goes to the first unit.
 */
export function moveLessonInUnitList(units: CourseUnit[], oldIndex: number, newIndex: number) {
  const list = toUnitList(units)
  const [moved] = list.splice(oldIndex, 1)
  if (moved?.type !== 'lesson') throw new Error(`no lesson at ${oldIndex} of the unit list`)
  list.splice(newIndex, 0, moved)
  const result = units.map((unit) => ({ ...unit, lessons: [] as string[] }))
  const leading: string[] = []
  let current: string[] = leading
  for (const item of list) {
    if (item.type === 'unit') current = result[item.unitIndex].lessons
    else current.push(item.lessonFullName)
  }
  if (result.length > 0) result[0].lessons.unshift(...leading)
  return result
}

/** Move a lesson to the end of the unit at `unitIndex`. */
export function moveLessonToUnit(units: CourseUnit[], lessonFullName: string, unitIndex: number) {
  return units.map((unit, index) => {
    const lessons = unit.lessons.filter((fullName) => fullName !== lessonFullName)
    return { ...unit, lessons: index === unitIndex ? [...lessons, lessonFullName] : lessons }
  })
}

/** Split the unit holding the lesson: the lesson and those after it in the unit become a new unit, right after. */
export function splitUnitAt(units: CourseUnit[], lessonFullName: string, title: string) {
  return units.flatMap((unit) => {
    const index = unit.lessons.indexOf(lessonFullName)
    if (index < 0) return [unit]
    return [
      { ...unit, lessons: unit.lessons.slice(0, index) },
      { id: nanoid(), title, lessons: unit.lessons.slice(index) }
    ]
  })
}

/**
 * Add a unit with `title`. The first unit of a course holds all its lessons, `lessons`; a later one is added empty,
 * at the end.
 */
export function addUnit(units: CourseUnit[], title: string, lessons: string[]) {
  if (units.length === 0) return [{ id: nanoid(), title, lessons }]
  return [...units, { id: nanoid(), title, lessons: [] }]
}

/**
 * The index of the unit that the lessons of the unit at `unitIndex` join when it is removed: the unit before it, or the
 * one after it for the first unit. It is `null` for the only unit, whose removal leaves the course undivided.
 */
export function getRemovalTargetIndex(units: CourseUnit[], unitIndex: number) {
  if (units.length <= 1) return null
  return unitIndex === 0 ? 1 : unitIndex - 1
}

/** Remove the unit at `unitIndex`. Its lessons join the unit `getRemovalTargetIndex` gives, and keep their order. */
export function removeUnit(units: CourseUnit[], unitIndex: number) {
  const intoIndex = getRemovalTargetIndex(units, unitIndex)
  if (intoIndex == null) return []
  const { lessons } = units[unitIndex]
  return units.flatMap((unit, index) => {
    if (index === unitIndex) return []
    if (index !== intoIndex) return [unit]
    return [
      {
        ...unit,
        lessons: intoIndex < unitIndex ? [...unit.lessons, ...lessons] : [...lessons, ...unit.lessons]
      }
    ]
  })
}

/** Move the unit at `unitIndex`, with its lessons, `offset` places later (or earlier, if negative). */
export function moveUnit(units: CourseUnit[], unitIndex: number, offset: number) {
  const newIndex = unitIndex + offset
  if (newIndex < 0 || newIndex >= units.length) return units
  const moved = [...units]
  const [unit] = moved.splice(unitIndex, 1)
  moved.splice(newIndex, 0, unit)
  return moved
}

export function renameUnit(units: CourseUnit[], unitIndex: number, title: string) {
  return units.map((unit, index) => (index === unitIndex ? { ...unit, title } : unit))
}
