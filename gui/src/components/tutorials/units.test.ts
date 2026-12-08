import { describe, expect, it } from 'vitest'

import type { TutorialCourse } from '@/apis/course-series'
import { findUnitIndexOfCourse, getSeriesUnits, getUnitHeading, getUnitLabel, toChineseNumeral } from './units'

function makeSeries(courses: string[], units: TutorialCourse['units'] = []) {
  return { id: '39', courses, units } as TutorialCourse
}

describe('series units as learners see them', () => {
  it('sees a series not divided into units as one untitled unit', () => {
    expect(getSeriesUnits(makeSeries(['curator/a', 'curator/b']))).toEqual([
      { id: null, title: null, courses: ['curator/a', 'curator/b'] }
    ])
  })

  it('leaves out units without courses', () => {
    const series = makeSeries(
      ['curator/a', 'curator/b'],
      [
        { id: 'u1', title: 'Unit 1', courses: ['curator/a'] },
        { id: 'u2', title: 'Unit 2', courses: [] },
        { id: 'u3', title: 'Unit 3', courses: ['curator/b'] }
      ]
    )
    const units = getSeriesUnits(series)
    expect(units.map((unit) => unit.id)).toEqual(['u1', 'u3'])
    expect(units.map((unit) => unit.title)).toEqual(['Unit 1', 'Unit 3'])
    expect(findUnitIndexOfCourse(units, 'curator/b')).toBe(1)
    expect(findUnitIndexOfCourse(units, 'curator/x')).toBe(-1)
  })

  it('numbers units in Chinese', () => {
    expect([1, 9, 10, 11, 20, 21, 99].map(toChineseNumeral)).toEqual([
      '一',
      '九',
      '十',
      '十一',
      '二十',
      '二十一',
      '九十九'
    ])
    expect(getUnitLabel(9)).toEqual({ en: 'Unit 10', zh: '单元十' })
    expect(getUnitHeading(0, 'Moving')).toEqual({ en: 'Unit 1: Moving', zh: '单元一、Moving' })
    expect(getUnitHeading(5, '变量、测量与计数')).toEqual({
      en: 'Unit 6: 变量、测量与计数',
      zh: '单元六、变量、测量与计数'
    })
  })

  it('numbers units past 99 in Arabic digits', () => {
    expect(toChineseNumeral(100)).toBe('100')
    expect(getUnitLabel(99)).toEqual({ en: 'Unit 100', zh: '单元100' })
  })
})
