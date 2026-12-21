import { describe, expect, it } from 'vitest'

import {
  addUnit,
  moveLessonInUnitList,
  moveLessonToUnit,
  moveUnit,
  removeUnit,
  renameUnit,
  splitUnitAt,
  toUnitList,
  toUnitsParams
} from './units'

const units = [
  { id: 'u1', title: 'Unit 1', lessons: ['a', 'b'] },
  { id: 'u2', title: 'Unit 2', lessons: ['c'] },
  { id: 'u3', title: 'Unit 3', lessons: [] }
]

/** The units as their titles and lessons, to compare without IDs. */
function brief(edited: Array<{ title: string; lessons: string[] }>) {
  return edited.map((unit) => `${unit.title}: ${unit.lessons.join(' ')}`.trim())
}

describe('unit list', () => {
  it('shows each unit as its header followed by its lessons', () => {
    expect(toUnitList(units)).toEqual([
      { type: 'unit', unitIndex: 0 },
      { type: 'lesson', lessonFullName: 'a' },
      { type: 'lesson', lessonFullName: 'b' },
      { type: 'unit', unitIndex: 1 },
      { type: 'lesson', lessonFullName: 'c' },
      { type: 'unit', unitIndex: 2 }
    ])
  })

  it('moves a lesson within its unit', () => {
    expect(brief(moveLessonInUnitList(units, 2, 1))).toEqual(['Unit 1: b a', 'Unit 2: c', 'Unit 3:'])
  })

  it('moves a lesson into the unit whose header it is dropped after, empty ones included', () => {
    expect(brief(moveLessonInUnitList(units, 1, 4))).toEqual(['Unit 1: b', 'Unit 2: c a', 'Unit 3:'])
    expect(brief(moveLessonInUnitList(units, 4, 5))).toEqual(['Unit 1: a b', 'Unit 2:', 'Unit 3: c'])
  })

  it('puts a lesson dropped before every header into the first unit', () => {
    expect(brief(moveLessonInUnitList(units, 4, 0))).toEqual(['Unit 1: c a b', 'Unit 2:', 'Unit 3:'])
  })

  it('keeps unit IDs, and leaves the given units as they are', () => {
    const before = structuredClone(units)
    expect(moveLessonInUnitList(units, 4, 1).map((unit) => unit.id)).toEqual(['u1', 'u2', 'u3'])
    expect(units).toEqual(before)
  })

  it('refuses to move a unit header', () => {
    expect(() => moveLessonInUnitList(units, 3, 0)).toThrow()
  })
})

describe('unit edits', () => {
  it('moves a lesson to the end of another unit', () => {
    expect(brief(moveLessonToUnit(units, 'a', 1))).toEqual(['Unit 1: b', 'Unit 2: c a', 'Unit 3:'])
  })

  it('splits a unit at a lesson into a new unit right after it', () => {
    const split = splitUnitAt(units, 'b', 'Unit 1b')
    expect(brief(split)).toEqual(['Unit 1: a', 'Unit 1b: b', 'Unit 2: c', 'Unit 3:'])
    expect(split[1].id).not.toBe('')
    expect(new Set(split.map((unit) => unit.id)).size).toBe(4)
  })

  it('puts all lessons into the first unit of a course, and adds later units empty', () => {
    expect(brief(addUnit([], 'Unit 1', ['a', 'b']))).toEqual(['Unit 1: a b'])
    const added = addUnit(units, 'Unit 4', ['a', 'b', 'c'])
    expect(brief(added)).toEqual(['Unit 1: a b', 'Unit 2: c', 'Unit 3:', 'Unit 4:'])
    expect(added[3].id).not.toBe('')
    expect(new Set(added.map((unit) => unit.id)).size).toBe(4)
  })

  it('merges the lessons of a removed unit into the unit before it, or after it for the first unit', () => {
    expect(brief(removeUnit(units, 1))).toEqual(['Unit 1: a b c', 'Unit 3:'])
    expect(brief(removeUnit(units, 0))).toEqual(['Unit 2: a b c', 'Unit 3:'])
  })

  it('leaves the course undivided when its only unit is removed', () => {
    expect(removeUnit([units[0]], 0)).toEqual([])
  })

  it('moves a unit with its lessons', () => {
    expect(brief(moveUnit(units, 1, -1))).toEqual(['Unit 2: c', 'Unit 1: a b', 'Unit 3:'])
    expect(moveUnit(units, 2, 1)).toBe(units)
  })

  it('renames a unit', () => {
    expect(brief(renameUnit(units, 2, 'Review'))).toEqual(['Unit 1: a b', 'Unit 2: c', 'Review:'])
  })
})

describe('unit writes', () => {
  it('writes the lessons of the units with them', () => {
    expect(toUnitsParams(moveUnit(units, 1, -1), units)).toEqual({
      units: moveUnit(units, 1, -1),
      lessons: ['c', 'a', 'b']
    })
  })

  it('leaves the lessons as they are when no unit is left', () => {
    const onlyUnit = [units[0]]
    expect(toUnitsParams(removeUnit(onlyUnit, 0), onlyUnit)).toEqual({ units: [], lessons: ['a', 'b'] })
  })
})
