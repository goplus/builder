import { Cancelled, capture } from '@/utils/exception'
import type { ByPage, PaginationParams } from '@/apis/common'
import { listSignedInUserCourses, type Course } from '@/apis/course'
import {
  deleteProject,
  getProject,
  listSignedInUserProjects,
  parseProjectFullName,
  ProjectType,
  type ProjectData
} from '@/apis/project'

async function listAll<T extends { id: string; owner: string }>(
  owner: string,
  list: (params: PaginationParams) => Promise<ByPage<T>>
) {
  const items = new Map<string, T>()
  let expected: number | null = null
  for (let pageIndex = 1; ; pageIndex++) {
    const { data, total } = await list({ pageIndex, pageSize: 100 })
    expected ??= total
    for (const item of data) {
      if (item.owner !== owner || items.has(item.id)) throw new Error('Inconsistent lesson or course list')
      items.set(item.id, item)
    }
    if (total !== expected || items.size > total || (data.length === 0 && items.size < total)) {
      throw new Error('Incomplete lesson or course list')
    }
    if (items.size === total) return [...items.values()]
  }
}

async function coursesByLesson(owner: string, signal: AbortSignal) {
  const courses = await listAll(owner, (params) =>
    listSignedInUserCourses({ ...params, orderBy: 'createdAt', sortOrder: 'asc' }, signal)
  )
  const byName = new Map<string, Course>()
  for (const course of courses) {
    for (const fullName of course.lessons) {
      const lesson = parseProjectFullName(fullName)
      if (lesson.owner !== owner) throw new Error('Unexpected lesson owner')
      byName.set(lesson.project, course)
    }
  }
  return byName
}

function isLesson(project: ProjectData) {
  return project.type === ProjectType.GuidedLesson || project.type === ProjectType.PlaygroundLesson
}

export async function listLessons(owner: string, signal: AbortSignal) {
  const projects = (type: ProjectType) =>
    listAll(owner, (params) =>
      listSignedInUserProjects({ ...params, type, orderBy: 'updatedAt', sortOrder: 'desc' }, signal)
    )
  const [guided, playground, courses] = await Promise.all([
    projects(ProjectType.GuidedLesson),
    projects(ProjectType.PlaygroundLesson),
    coursesByLesson(owner, signal)
  ])
  return [...guided, ...playground]
    .filter(isLesson)
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
    .map((project) => ({ project, course: courses.get(project.name) ?? null }))
}

// DELETE addresses projects by name. Recheck identity and course membership in small batches.
export async function deleteUnassignedLessons(
  lessons: ProjectData[],
  currentOwner: () => string | null,
  signal: AbortSignal
) {
  let deleted = 0
  const batchSize = 8
  for (let i = 0; i < lessons.length; i += batchSize) {
    const batch = lessons.slice(i, i + batchSize)
    const owner = batch[0].owner
    if (signal.aborted || currentOwner() !== owner) throw new Cancelled()
    const courses = await coursesByLesson(owner, signal)
    await Promise.all(
      batch.map(async (lesson) => {
        if (lesson.owner !== owner || !isLesson(lesson) || courses.has(lesson.name)) return
        try {
          const current = await getProject(owner, lesson.name, signal)
          if (
            signal.aborted ||
            currentOwner() !== owner ||
            current.id !== lesson.id ||
            current.type !== lesson.type ||
            current.owner !== owner ||
            current.name !== lesson.name ||
            current.revision !== lesson.revision
          )
            return
          await deleteProject(owner, lesson.name)
          deleted++
        } catch (error) {
          if (!signal.aborted) capture(error, 'Failed to delete an unassigned lesson')
        }
      })
    )
  }
  return deleted
}
