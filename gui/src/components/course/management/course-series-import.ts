import { isEqual } from 'lodash'
import { nanoid } from 'nanoid'
import { ApiException, ApiExceptionCode } from '@/apis/common/exception'
import {
  addCourseSeries,
  deleteCourseSeries,
  getCourseSeries,
  listSignedInUserCourseSeries,
  updateCourseSeries,
  type CourseSeries,
  type CourseSeriesDetail,
  type CourseSeriesProject
} from '@/apis/course-series'
import {
  addProject,
  deleteProject,
  getProject,
  isProjectNameTaken,
  projectNameMaxLength,
  ProjectType,
  Visibility,
  type ProjectData
} from '@/apis/project'
import { createProjectRelease, generateReleaseName } from '@/apis/project-release'
import { validateGuidedCourseEntrypoint } from '@/components/course/guided-entrypoint'
import { defaultProjectThumbnail } from '@/components/project/default-project'
import { createAIDescriptionFiles } from '@/models/common'
import { saveFile, saveFiles } from '@/models/common/cloud'
import { readGuidedCourseConfig } from '@/models/guided-course/project'
import type { ProjectSerialized } from '@/models/project'
import { ActionException, capture, DefaultException } from '@/utils/exception'
import { rewriteGuidedExample } from './course-series-examples'
import type { SeriesArchive } from './course-series-file'
import { courseProjectTypes } from './kind'

/** The replacement was committed. Only the old projects listed in this warning still need attention. */
export class CourseSeriesImportCleanupError extends DefaultException {
  constructor(
    public series: CourseSeries,
    projects: string[]
  ) {
    super({
      en: `The series was imported. These old projects could not be removed: ${projects.join(', ')}.`,
      zh: `课程系列已导入。以下旧项目未能删除：${projects.join('、')}。`
    })
  }
}

function apiError(error: unknown, code: ApiExceptionCode) {
  return error instanceof ApiException && error.code === code
}

function requestRejected(error: unknown) {
  return error instanceof ApiException && error.code >= 40000 && error.code < 50000
}

function seriesFields({ title, description, thumbnail, order, units, courseIDs }: CourseSeries) {
  return { title, description, thumbnail, order, units, courseIDs }
}

function unchanged(before: CourseSeries, after: CourseSeries) {
  return before.updatedAt === after.updatedAt && isEqual(seriesFields(before), seriesFields(after))
}

type ImportedProject = Pick<ProjectData, 'owner' | 'name' | 'id' | 'revision' | 'releaseCount'>

/** Only delete the same project, still unmodified and outside every series owned by this account. */
async function removeProjects(projects: (ImportedProject | CourseSeriesProject)[]) {
  if (projects.length === 0) return []
  const referenced = new Set<string>()
  try {
    for (let pageIndex = 1; ; pageIndex++) {
      const pageSize = 100
      const { data, total } = await listSignedInUserCourseSeries({ pageIndex, pageSize })
      for (const series of data) for (const id of series.courseIDs) referenced.add(id)
      if (pageIndex * pageSize >= total) break
    }
  } catch (error) {
    capture(error, 'Failed to check course memberships during import cleanup')
    return projects.map((project) => `${project.owner}/${project.name}`)
  }
  const kept: string[] = []
  for (const project of projects) {
    try {
      const current = await getProject(project.owner, project.name)
      const changed =
        'revision' in project
          ? current.revision !== project.revision || current.releaseCount !== project.releaseCount
          : current.updatedAt !== project.updatedAt
      if (current.id === project.id && !referenced.has(project.id) && !changed) {
        await deleteProject(project.owner, project.name)
        continue
      }
    } catch (error) {
      if (apiError(error, ApiExceptionCode.errorNotFound)) continue
      capture(error, 'Failed to remove a project during course series import cleanup')
    }
    kept.push(`${project.owner}/${project.name}`)
  }
  return kept
}

type ImportOptions = {
  owner: string
  target: CourseSeriesDetail | null
  newSeriesOrder: number
  createReleases: boolean
  onProgress?: (completed: number, total: number) => void
  onCommit?: () => void
}

export async function importCourseSeriesFile(
  archive: SeriesArchive,
  options: ImportOptions,
  signal?: AbortSignal
): Promise<CourseSeries> {
  const { target, owner, createReleases } = options
  const { kind, title, description } = archive.series
  if (target != null && (target.owner !== owner || target.kind !== kind)) {
    throw new DefaultException({
      en: 'Choose one of your own series of the same course type.',
      zh: '请选择自己拥有且课程类型相同的系列。'
    })
  }
  signal?.throwIfAborted()
  const total = (archive.projects?.length ?? 0) + archive.courses.length
  let completed = 0
  options.onProgress?.(completed, total)
  if (createReleases && kind === 'guided') {
    for (const { project } of archive.courses) {
      const { entrypoint } = await readGuidedCourseConfig(project.files, signal)
      const error = validateGuidedCourseEntrypoint(entrypoint)
      if (error != null) throw new DefaultException(error)
    }
  }
  const thumbnail = await saveFile(archive.series.thumbnail ?? defaultProjectThumbnail, { signal })
  const fields = {
    title,
    description,
    thumbnail,
    order: target?.order ?? archive.series.order ?? options.newSeriesOrder
  }
  const createdCourses: ImportedProject[] = []
  const createdExamples: ImportedProject[] = []
  let unconfirmedCourse: string | null = null
  // A suffix chosen for a collision should not take a name explicitly requested later in the file.
  const requestedNames = new Set([
    ...(archive.projects ?? []).map(({ name }) => name.toLowerCase()),
    ...archive.courses.flatMap(({ name }) => (name == null ? [] : [name.toLowerCase()]))
  ])
  async function create(
    serialized: ProjectSerialized,
    type: ProjectType,
    base: string,
    publish: boolean,
    generated = false
  ) {
    const { metadata, files } = serialized
    const [{ fileCollection }, thumbnail] = await Promise.all([
      saveFiles({ ...files, ...createAIDescriptionFiles(metadata) }, signal),
      metadata.thumbnail == null ? '' : saveFile(metadata.thumbnail, { signal })
    ])
    for (let index = 1; ; index++) {
      signal?.throwIfAborted()
      const suffix = index === 1 ? '' : `-${index}`
      const name = base.slice(0, projectNameMaxLength - suffix.length) + suffix
      if ((generated || suffix) && requestedNames.has(name.toLowerCase())) continue
      const params = {
        type,
        name,
        displayName: metadata.displayName || base,
        description: metadata.description,
        instructions: metadata.instructions,
        extraSettings: metadata.extraSettings,
        visibility: publish ? Visibility.Public : Visibility.Private,
        files: fileCollection,
        thumbnail
      }
      let project: ProjectData
      signal?.throwIfAborted()
      try {
        // A sent creation must return its ID for rollback even if the user cancels in the meantime.
        project = await addProject(params)
      } catch (error) {
        // CreateProject reports duplicate keys as InvalidArgs. Check the name before retrying a validation error.
        if (apiError(error, ApiExceptionCode.errorInvalidArgs) || apiError(error, ApiExceptionCode.errorConflict)) {
          if (await isProjectNameTaken(owner, name, signal)) continue
        }
        if (requestRejected(error)) throw error
        try {
          await getProject(owner, name)
        } catch (readError) {
          if (apiError(readError, ApiExceptionCode.errorNotFound)) throw error
        }
        if (type !== ProjectType.Game) unconfirmedCourse = `${owner}/${name}`
        throw new ActionException(error, {
          en: `Could not confirm creation of ${owner}/${name}. Check the project before importing again.`,
          zh: `无法确认项目 ${owner}/${name} 是否已创建。请先检查项目再决定是否重新导入。`
        })
      }
      const record: ImportedProject = {
        id: project.id,
        owner: project.owner,
        name: project.name,
        revision: project.revision,
        releaseCount: project.releaseCount
      }
      if (type === ProjectType.Game) createdExamples.push(record)
      else createdCourses.push(record)
      signal?.throwIfAborted()
      if (publish) {
        const releaseName = generateReleaseName()
        try {
          await createProjectRelease(project.owner, project.name, {
            name: releaseName,
            description: `Imported from course series "${title}"`,
            projectRevision: project.revision
          })
        } catch (error) {
          if (requestRejected(error)) throw error
          const current = await getProject(project.owner, project.name)
          if (current.id !== project.id || current.latestRelease?.name !== releaseName) throw error
        }
        record.releaseCount++
      }
      return record
    }
  }

  signal?.throwIfAborted()
  let destination: CourseSeries
  if (target != null) destination = target
  else {
    try {
      destination = await addCourseSeries({ ...fields, kind, courseIDs: [] })
    } catch (error) {
      if (requestRejected(error)) throw error
      throw new ActionException(error, {
        en: 'Could not confirm creation of the empty destination series. Check your series before importing again.',
        zh: '无法确认目标空系列是否已创建。请先检查系列列表再决定是否重新导入。'
      })
    }
  }

  let imported: CourseSeries
  let commitUncertain = false
  try {
    const examples = new Map<string, ImportedProject>()
    const exampleKey = (owner: string, name: string) => `${owner}/${name}`.toLowerCase()
    for (const item of archive.projects ?? []) {
      signal?.throwIfAborted()
      const key = exampleKey(item.owner, item.name)
      if (!examples.has(key)) examples.set(key, await create(item.project, ProjectType.Game, item.name, true))
      options.onProgress?.(++completed, total)
    }
    const courseIDs: string[] = []
    for (const course of archive.courses) {
      signal?.throwIfAborted()
      const project =
        kind === 'guided'
          ? await rewriteGuidedExample(course.project, (owner, name) => examples.get(exampleKey(owner, name)), signal)
          : course.project
      const type = courseProjectTypes[kind]
      const name = course.name ?? `course-${destination.id}-${courseIDs.length + 1}`
      courseIDs.push((await create(project, type, name, createReleases, course.name == null)).id)
      options.onProgress?.(++completed, total)
    }
    let offset = 0
    const units = archive.units.map(({ title, courseCount }) => {
      const start = offset
      offset += courseCount
      return { id: nanoid(), title, courseIDs: courseIDs.slice(start, offset) }
    })
    const params = { ...fields, courseIDs, units }
    const beforeWrite = await getCourseSeries(destination.id, signal)
    if (!unchanged(destination, beforeWrite)) {
      throw new DefaultException({
        en: 'The destination series changed during the import. Review its current contents and try again.',
        zh: '目标系列在导入期间发生变化。请检查当前内容后重试。'
      })
    }
    signal?.throwIfAborted()
    options.onCommit?.()
    try {
      imported = await updateCourseSeries(destination.id, params)
    } catch (error) {
      if (requestRejected(error)) throw error
      // A failed response can arrive after the write. Only the complete expected series confirms the commit.
      commitUncertain = true
      const current = await getCourseSeries(destination.id)
      if (!isEqual(seriesFields(current), params)) {
        // An unchanged destination confirms that our members were not installed. A different edit needs inspection.
        commitUncertain = !unchanged(destination, current)
        throw error
      }
      imported = current
    }
  } catch (error) {
    if (commitUncertain) {
      throw new ActionException(error, {
        en: `Could not confirm the import into series ${destination.id}. Its projects were kept. Check the series before importing again.`,
        zh: `无法确认系列 ${destination.id} 的导入结果，相关项目已保留。请先检查系列再决定是否重新导入。`
      })
    }
    const kept = await removeProjects(createdCourses)
    if (unconfirmedCourse != null) kept.push(unconfirmedCourse)
    // A retained Guided course may still link to its imported Game. Undo the dependents first.
    if (kept.length === 0) kept.push(...(await removeProjects(createdExamples)))
    else kept.push(...createdExamples.map(({ owner, name }) => `${owner}/${name}`))
    if (target == null) {
      try {
        const fresh = await getCourseSeries(destination.id)
        if (unchanged(destination, fresh)) await deleteCourseSeries(destination.id)
        else kept.push(`series ${destination.id}`)
      } catch (cleanupError) {
        if (!apiError(cleanupError, ApiExceptionCode.errorNotFound)) kept.push(`series ${destination.id}`)
      }
    }
    if (kept.length === 0) {
      // Different transports can reject differently on abort. Once cleanup is complete, report the original cancellation.
      if (!(error instanceof ActionException)) signal?.throwIfAborted()
      throw error
    }
    throw new ActionException(error, {
      en: `Import stopped. These items were kept: ${kept.join(', ')}. Check them before importing again.`,
      zh: `导入已停止。以下内容已保留：${kept.join('、')}。请先检查再决定是否重新导入。`
    })
  }
  const kept = await removeProjects(target?.courses ?? [])
  if (kept.length > 0) throw new CourseSeriesImportCleanupError(imported, kept)
  return imported
}
