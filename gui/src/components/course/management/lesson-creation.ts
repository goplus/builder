/**
 * When creating a lesson from course management, the project is created first and then added to the course or unit. These are two requests that can fail separately.
 */

import { capture, DefaultException } from '@/utils/exception'
import {
  addProject,
  deleteProject,
  stringifyProjectFullName,
  type AddProjectParams,
  type ProjectData
} from '@/apis/project'
import { getCourse, type Course } from '@/apis/course'
import type { UpdateCourse } from '@/stores/course'
import { toUnitsParams } from './units'

type LessonPosition =
  | 'end'
  | {
      /** Append to the unit with this ID. */
      unit: string
    }
  | {
      /** Insert immediately after the lesson with this full name (owner/name). */
      afterLesson: string
    }

class MissingLessonPosition extends DefaultException {}

/**
 * One attempt at creating a lesson, kept across retries. Once the project exists, running again only retries
 * adding it, so a failed add followed by another "Create" does not leave a second project behind. Giving up deletes a
 * project that was not added to the course.
 */
export class LessonCreation {
  private created: ProjectData | null = null
  private added = false

  constructor(
    private courseID: string,
    private updateCourse: UpdateCourse,
    private position: LessonPosition = 'end'
  ) {}

  get createdProject() {
    return this.created
  }

  /** Create the project from what `getParams` gives, unless an earlier run already did, then add it to the course. */
  async run(getParams: () => Promise<AddProjectParams>): Promise<{ project: ProjectData; course: Course }> {
    if (this.created == null) this.created = await addProject(await getParams())
    const project = this.created
    try {
      const course = await insertLessonIntoCourse(
        this.courseID,
        stringifyProjectFullName(project.owner, project.name),
        this.updateCourse,
        this.position
      )
      this.added = true
      return { project, course }
    } catch (cause) {
      if (cause instanceof MissingLessonPosition) {
        const reason = cause.userMessage
        throw new DefaultException({
          en: `the project was created but could not be added because ${reason.en}. Click "Cancel" to discard it, then start again from the course page`,
          zh: `项目已创建，但${reason.zh}，无法加入课程。请点击“取消”删除该项目，再从课程页面重新操作`
        })
      }
      capture(cause, 'failed to add a lesson to its course')
      throw new DefaultException({
        en: `"${project.displayName}" was created, but adding it to the course failed. Click "Create" again to retry adding it; no second lesson will be created.`,
        zh: `"${project.displayName}"已经创建，但加入课程失败。再点一次"创建"只会重试加入，不会再建一节课。`
      })
    }
  }

  /**
   * Delete the project if it was created but not added to the course. Not to be called while `run` is under way: a
   * project still being created or added would be missed, or deleted while it is being added.
   */
  async abandon() {
    const project = this.created
    if (project == null || this.added) return
    this.created = null
    try {
      await deleteProject(project.owner, project.name)
    } catch (e) {
      capture(e, 'failed to delete a lesson project that was not added to its course')
    }
  }
}

/**
 * Append at the end of the course or a specified unit, or insert immediately after another lesson.
 * Read the latest course to follow a moved lesson. If a previous write succeeded but its response was
 * lost, return the course without adding the lesson again.
 *
 * @throws {MissingLessonPosition} If the specified unit or source lesson is no longer in the course.
 */
export async function insertLessonIntoCourse(
  courseID: string,
  lessonFullName: string,
  updateCourse: UpdateCourse,
  position: LessonPosition = 'end'
): Promise<Course> {
  const current = await getCourse(courseID)
  if (current.lessons.includes(lessonFullName)) return current

  let unit
  let index: number
  if (position === 'end') {
    unit = current.units.at(-1)
    index = (unit ?? current).lessons.length
  } else if ('unit' in position) {
    unit = current.units.find((u) => u.id === position.unit)
    if (unit == null) {
      throw new MissingLessonPosition({ en: 'the selected unit no longer exists', zh: '指定的单元已不存在' })
    }
    index = unit.lessons.length
  } else {
    unit = current.units.find((u) => u.lessons.includes(position.afterLesson))
    const sourceIndex = (unit ?? current).lessons.indexOf(position.afterLesson)
    if (sourceIndex < 0 || (current.units.length > 0 && unit == null)) {
      throw new MissingLessonPosition({
        en: 'the original lesson is no longer in this course',
        zh: '原课已不在该课程中'
      })
    }
    index = sourceIndex + 1
  }
  const lessons = [...(unit ?? current).lessons]
  lessons.splice(index, 0, lessonFullName)
  if (unit == null) return updateCourse(courseID, { lessons })
  const units = current.units.map((u) => (u === unit ? { ...u, lessons } : u))
  return updateCourse(courseID, toUnitsParams(units, current.units))
}
