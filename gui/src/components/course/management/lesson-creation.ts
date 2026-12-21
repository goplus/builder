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
    /** The unit to add the lesson to, in a course divided into units. */
    private unitID: string | null = null
  ) {}

  get createdProject() {
    return this.created
  }

  /** Create the project from what `getParams` gives, unless an earlier run already did, then add it to the course. */
  async run(getParams: () => Promise<AddProjectParams>): Promise<{ project: ProjectData; course: Course }> {
    if (this.created == null) this.created = await addProject(await getParams())
    const project = this.created
    try {
      const course = await appendLessonToCourse(
        this.courseID,
        stringifyProjectFullName(project.owner, project.name),
        this.updateCourse,
        this.unitID
      )
      this.added = true
      return { project, course }
    } catch (cause) {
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
 * Append a lesson to a course, unless it is already there (e.g. a retry after a lost response). In a course
 * divided into units it goes at the end of the unit `unitID`, or of the last unit if that one is gone or not given.
 * The course is read right before the write and only its lesson list, with its units if it is divided, is sent, so
 * lessons added and fields edited meanwhile are not overwritten. A gap between the read and the write remains; closing it needs a
 * server-side append.
 */
export async function appendLessonToCourse(
  courseID: string,
  lessonFullName: string,
  updateCourse: UpdateCourse,
  unitID: string | null = null
): Promise<Course> {
  const current = await getCourse(courseID)
  if (current.lessons.includes(lessonFullName)) return current
  if (current.units.length === 0) {
    return updateCourse(courseID, { lessons: [...current.lessons, lessonFullName] })
  }
  const unit = current.units.find((u) => u.id === unitID) ?? current.units[current.units.length - 1]
  const units = current.units.map((u) => (u === unit ? { ...u, lessons: [...u.lessons, lessonFullName] } : u))
  return updateCourse(courseID, toUnitsParams(units, current.units))
}
