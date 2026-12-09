import { cloneDeep } from 'lodash'
import { nanoid } from 'nanoid'
import { shallowReactive, shallowRef } from 'vue'
import type { Course, UpdateCourseParams } from '@/apis/course'
import type { CourseSeries, CourseSeriesUnit } from '@/apis/course-series'
import type { Files } from '@/models/common/file'

/** Session-only data for the duplication UI demo. Never publish its IDs or edits to the server. */
export class CourseDuplicationDemo {
  readonly data
  private files = new Map<string, Files>()

  constructor(series: CourseSeries, courses: Course[], units: CourseSeriesUnit[]) {
    this.data = shallowRef({
      series: cloneDeep({ ...series, courseIDs: courses.map((course) => course.id), units }),
      courses: cloneDeep(courses)
    })
  }

  duplicate(sourceID: string, suffix: string) {
    const { series, courses } = this.data.value
    const index = courses.findIndex((course) => course.id === sourceID)
    if (index < 0) throw new Error('Source course not found')
    const now = new Date().toISOString()
    const copy: Course = {
      ...cloneDeep(courses[index]),
      id: `demo-copy-${nanoid()}`,
      title: courses[index].title + suffix,
      createdAt: now,
      updatedAt: now
    }
    const copiedFiles = this.files.get(sourceID)
    if (copiedFiles != null) this.files.set(copy.id, { ...copiedFiles })
    const next = [...courses]
    next.splice(index + 1, 0, copy)
    this.data.value = {
      series: {
        ...series,
        courseIDs: next.map((course) => course.id),
        units: series.units.map((unit) => {
          const index = unit.courseIDs.indexOf(sourceID)
          if (index < 0) return unit
          const courseIDs = [...unit.courseIDs]
          courseIDs.splice(index + 1, 0, copy.id)
          return { ...unit, courseIDs }
        })
      },
      courses: next
    }
    return copy
  }

  updateCourse(id: string, params: UpdateCourseParams) {
    const { series, courses } = this.data.value
    const source = courses.find((course) => course.id === id)
    if (source == null) throw new Error('Demo course not found')
    const course = { ...source, ...cloneDeep(params), updatedAt: new Date().toISOString() } as Course
    this.data.value = { series, courses: courses.map((item) => (item.id === id ? course : item)) }
    return course
  }

  getFiles(id: string) {
    return this.files.get(id) ?? null
  }

  saveFiles(id: string, files: Files) {
    const course = this.updateCourse(id, {})
    this.files.set(id, { ...files })
    return course
  }

  setOrder(courseIDs: string[], units = this.data.value.series.units) {
    const { series, courses } = this.data.value
    this.data.value = {
      series: { ...series, courseIDs: [...courseIDs], units: cloneDeep(units) },
      courses: courseIDs.flatMap((id) => courses.find((course) => course.id === id) ?? [])
    }
  }

  removeCourse(id: string) {
    const { series } = this.data.value
    this.files.delete(id)
    this.setOrder(
      series.courseIDs.filter((courseID) => courseID !== id),
      series.units.map((unit) => ({ ...unit, courseIDs: unit.courseIDs.filter((courseID) => courseID !== id) }))
    )
  }
}

const demos = shallowReactive(new Map<string, CourseDuplicationDemo>())

export function getCourseDuplicationDemo(owner: string, seriesID: string) {
  return demos.get(JSON.stringify([owner, seriesID])) ?? null
}

export function startCourseDuplicationDemo(series: CourseSeries, courses: Course[], units: CourseSeriesUnit[]) {
  const key = JSON.stringify([series.owner, series.id])
  let demo = demos.get(key)
  if (demo == null) {
    demo = new CourseDuplicationDemo(series, courses, units)
    demos.set(key, demo)
  }
  return demo
}

export function findCourseDuplicationDemo(course: Course) {
  return (
    [...demos.values()].find(
      (demo) => demo.data.value.series.owner === course.owner && demo.data.value.series.courseIDs.includes(course.id)
    ) ?? null
  )
}
