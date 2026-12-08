import { isEqual } from 'lodash'
import { nanoid } from 'nanoid'
import { z } from 'zod'
import { ActionException, Cancelled, capture, DefaultException } from '@/utils/exception'
import { getExtFromMime } from '@/utils/file'
import { extname, filename, validatePathSegment } from '@/utils/path'
import { ProgressReporter } from '@/utils/progress'
import { unzip, zip, type Unzipped, type Zippable } from '@/utils/zip'
import { ApiException, ApiExceptionCode } from '@/apis/common/exception'
import {
  addTutorialCourse,
  deleteTutorialCourse,
  getTutorialCourse,
  listSignedInUserTutorialCourses,
  updateTutorialCourse,
  courseSeriesDescriptionMaxLength,
  courseSeriesTitleMaxLength,
  courseSeriesUnitTitleMaxLength,
  type TutorialCourse
} from '@/apis/course-series'
import {
  addProject,
  deleteProject,
  getProject,
  isProjectNameTaken,
  parseProjectFullName,
  projectNameMaxLength,
  stringifyProjectFullName,
  ProjectType,
  Visibility,
  type ProjectData
} from '@/apis/project'
import { createProjectRelease } from '@/apis/project-release'
import { createAIDescriptionFiles } from '@/models/common'
import { cloudHelpers, createFileWithUniversalUrl, saveFile, saveFiles } from '@/models/common/cloud'
import { File as LazyFile } from '@/models/common/file'
import { xbpHelpers } from '@/models/common/xbp'
import { GuidedCourseProject } from '@/models/guided-course/project'
import { PlaygroundCourseProject } from '@/models/playground-course/project'
import { generateReleaseName, type ProjectSerialized } from '@/models/project'
import type { SeriesWithCourses } from '@/stores/course-series'
import { defaultCourseThumbnail } from '@/components/project/common/default-course-thumbnail'
import { courseProjectTypes } from './kind'

const manifestFileName = 'course-series.json'
const format = 'xbuilder-course-series'
const version = 4
const archivePath = z
  .string()
  .refine((path) => !path.includes('\\') && path.split('/').every((part) => validatePathSegment(part) == null))
const projectName = z
  .string()
  .min(1)
  .max(projectNameMaxLength)
  .regex(/^[\w-]+$/)
const projectEntry = z.object({ path: archivePath, owner: z.string().min(1).optional(), name: projectName.optional() })
const exampleEntry = z.object({ path: archivePath, owner: z.string().min(1), name: projectName })
const manifestSchema = z.object({
  format: z.literal(format),
  version: z.literal(version),
  courseSeries: z.object({
    kind: z.enum(['guided', 'playground']),
    title: z.string().min(1).max(courseSeriesTitleMaxLength),
    description: z.string().max(courseSeriesDescriptionMaxLength),
    order: z.number().int().optional(),
    thumbnail: z.object({ path: archivePath }).nullable()
  }),
  courses: z.array(projectEntry),
  units: z
    .array(
      z.object({
        title: z.string().min(1).max(courseSeriesUnitTitleMaxLength),
        courseCount: z.number().int().nonnegative()
      })
    )
    .default([]),
  projects: z.array(exampleEntry).default([])
})
type Manifest = z.infer<typeof manifestSchema>

function checkType(project: ProjectSerialized, expected: ProjectType, label: string) {
  if (project.metadata.type !== expected)
    throw new DefaultException({
      en: `Expected a ${expected} project in ${label}`,
      zh: `${label} 中的项目应为 ${expected} 类型`
    })
}

type ProjectAddress = { owner: string; name: string }

export async function exportCourseSeriesFile(
  series: TutorialCourse,
  { signal, onProgress }: CourseSeriesFileTaskOptions = {}
): Promise<globalThis.File> {
  signal?.throwIfAborted()
  onProgress?.({ step: 'read', done: 0, total: 0, files: null })
  const entries: Zippable = {}
  const manifest: Manifest = {
    format,
    version,
    courseSeries: {
      kind: series.kind,
      title: series.title,
      description: series.description,
      order: series.order,
      thumbnail: null
    },
    courses: [],
    units: series.units.map((unit) => ({ title: unit.title, courseCount: unit.courses.length })),
    projects: []
  }
  onProgress?.({ step: 'download', done: 0, total: series.courses.length, files: null })
  if (series.thumbnail) {
    const cover = createFileWithUniversalUrl(series.thumbnail)
    const path = 'thumbnails/course-series' + (extname(cover.name) || '.' + (getExtFromMime(cover.type) ?? 'jpg'))
    entries[path] = new Uint8Array(await cover.arrayBuffer(signal))
    manifest.courseSeries.thumbnail = { path }
  }

  const examples = new Map<string, ProjectAddress>()
  let completed = 0
  async function writeProject(path: string, project: ProjectSerialized) {
    const xbp = await xbpHelpers.save(project, signal)
    entries[path] = new Uint8Array(await xbp.arrayBuffer())
    signal?.throwIfAborted()
    completed++
    onProgress?.({ step: 'download', done: completed, total: series.courses.length + examples.size, files: null })
  }
  for (const [index, fullName] of series.courses.entries()) {
    const { owner, project: name } = parseProjectFullName(fullName)
    signal?.throwIfAborted()
    const project = await cloudHelpers.load(owner, name, false, signal)
    checkType(project, courseProjectTypes[series.kind], name)
    if (series.kind === 'guided') {
      const course = new GuidedCourseProject()
      try {
        await course.loadFiles(project.files, signal)
        addExample(examples, course.entrypoint)
      } finally {
        course.dispose()
      }
    }
    const path = `courses/${index}.xbp`
    await writeProject(path, project)
    manifest.courses.push({ owner, name, path })
  }
  for (const address of examples.values()) {
    const project = await cloudHelpers.load(address.owner, address.name, true, signal)
    checkType(project, ProjectType.Game, address.owner + '/' + address.name)
    const path = `projects/${manifest.projects.length}.xbp`
    await writeProject(path, project)
    manifest.projects.push({ ...address, path })
  }
  entries[manifestFileName] = new TextEncoder().encode(JSON.stringify(manifest))
  // Each XBP is already compressed.
  signal?.throwIfAborted()
  onProgress?.({ step: 'pack', done: 0, total: 0, files: null })
  const bytes = await zip(entries, { level: 0, signal })
  return new globalThis.File([bytes], series.title + '.xbcs.zip', { type: 'application/zip' })
}

export type CourseSeriesFileStep = 'read' | 'check' | 'download' | 'pack' | 'upload' | 'commit' | 'cleanup' | 'undo'
export type CourseSeriesFileProgress = {
  step: CourseSeriesFileStep
  /** Items of this step done, out of total. A total of 0 means the step is not counted. */
  done: number
  total: number
  /** Files saved during Playground course uploads. */
  files: { done: number; total: number } | null
}

type CourseSeriesFileTaskOptions = {
  signal?: AbortSignal
  onProgress?: (progress: CourseSeriesFileProgress) => void
}

export type SeriesArchive = {
  series: Omit<Manifest['courseSeries'], 'thumbnail'> & { thumbnail: LazyFile | null }
  courses: Array<{ name?: string; project: ProjectSerialized }>
  units: Manifest['units']
  /** Sample Game projects opened by Guided lessons, identified by the address in the original entrypoint. */
  projects: Array<ProjectAddress & { project: ProjectSerialized }>
}

/** Reads and checks the archive before anything is written to the destination. */
export async function readCourseSeriesFile(
  file: globalThis.File,
  { signal, onProgress }: CourseSeriesFileTaskOptions = {}
): Promise<SeriesArchive> {
  try {
    signal?.throwIfAborted()
    const bytes = new Uint8Array(await file.arrayBuffer())
    signal?.throwIfAborted()
    const entries = await unzip(bytes, { signal })
    onProgress?.({ step: 'check', done: 0, total: 0, files: null })
    const raw = JSON.parse(new TextDecoder().decode(readEntry(entries, manifestFileName)))
    if (raw?.format !== format || raw?.version !== version)
      throw new DefaultException({
        en: 'Unsupported course series file format',
        zh: '不支持的课程系列文件格式'
      })
    const { courseSeries, courses, units, projects } = manifestSchema.parse(raw)
    if (units.length && units.reduce((sum, unit) => sum + unit.courseCount, 0) !== courses.length) {
      throw new DefaultException({
        en: 'The unit course counts do not match the course list',
        zh: '单元课程数与课程序列不符'
      })
    }
    const usedPaths = new Set([manifestFileName])
    function takeEntry(path: string) {
      if (usedPaths.has(path)) throw new DefaultException({ en: `Repeated file: ${path}`, zh: `文件重复：${path}` })
      usedPaths.add(path)
      return readEntry(entries, path)
    }
    async function readProject(path: string, type: ProjectType) {
      signal?.throwIfAborted()
      const project = await xbpHelpers.load(new globalThis.File([takeEntry(path)], filename(path)))
      signal?.throwIfAborted()
      checkType(project, type, path)
      return project
    }
    let thumbnail: LazyFile | null = null
    if (courseSeries.thumbnail != null) {
      const path = courseSeries.thumbnail.path
      const data = takeEntry(path)
      thumbnail = new LazyFile(filename(path), async () => data.slice().buffer)
    }
    const serializedCourses: SeriesArchive['courses'] = []
    const expectedExamples = new Map<string, ProjectAddress>()
    for (const course of courses) {
      const project = await readProject(course.path, courseProjectTypes[courseSeries.kind])
      const model = courseSeries.kind === 'guided' ? new GuidedCourseProject() : new PlaygroundCourseProject()
      try {
        // Validate the files through the editor model; keep the original XBP files, including additional assets.
        await model.load(project, signal)
        if (model instanceof GuidedCourseProject) addExample(expectedExamples, model.entrypoint)
      } finally {
        model.dispose()
      }
      serializedCourses.push({ name: course.name, project })
    }
    const serializedExamples: SeriesArchive['projects'] = []
    for (const { owner, name, path } of projects) {
      if (!expectedExamples.delete(exampleKey({ owner, name })))
        throw new DefaultException({
          en: `Unexpected sample project ${owner}/${name}`,
          zh: `课程未引用此示例项目，或清单中重复列出了它：${owner}/${name}`
        })
      serializedExamples.push({ owner, name, project: await readProject(path, ProjectType.Game) })
    }
    if (expectedExamples.size > 0) {
      const missing = [...expectedExamples.values()].map(({ owner, name }) => owner + '/' + name).join(', ')
      throw new DefaultException({ en: `Missing sample projects: ${missing}`, zh: `缺少示例项目：${missing}` })
    }
    signal?.throwIfAborted()
    return { series: { ...courseSeries, thumbnail }, courses: serializedCourses, units, projects: serializedExamples }
  } catch (cause) {
    signal?.throwIfAborted()
    if (cause instanceof DefaultException || cause instanceof Cancelled) throw cause
    throw new ActionException(cause, { en: 'Invalid course series file', zh: '无效的课程系列文件' })
  }
}

function apiError(error: unknown, code: ApiExceptionCode) {
  return error instanceof ApiException && error.code === code
}

function requestRejected(error: unknown) {
  return error instanceof ApiException && error.code >= 40000 && error.code < 50000
}

function seriesFields({ title, description, thumbnail, order, units, courses }: TutorialCourse) {
  return { title, description, thumbnail, order, units, courses }
}

function unchanged(before: TutorialCourse, after: TutorialCourse) {
  return before.updatedAt === after.updatedAt && isEqual(seriesFields(before), seriesFields(after))
}

type ImportedProject = Pick<ProjectData, 'owner' | 'name' | 'id' | 'revision' | 'releaseCount'>

/** Check identity, edits, and series membership before cleanup. The subsequent delete is unconditional. */
async function removeProjects(projects: (ImportedProject & { updatedAt?: string })[]) {
  if (projects.length === 0) return []
  const referenced = new Set<string>()
  try {
    for (let pageIndex = 1; ; pageIndex++) {
      const pageSize = 100
      const { data, total } = await listSignedInUserTutorialCourses({ pageIndex, pageSize })
      for (const series of data) for (const fullName of series.courses) referenced.add(fullName)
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
      if (
        current.id === project.id &&
        !referenced.has(stringifyProjectFullName(current.owner, current.name)) &&
        current.revision === project.revision &&
        current.releaseCount === project.releaseCount &&
        (project.updatedAt == null || current.updatedAt === project.updatedAt)
      ) {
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

type ImportOptions = CourseSeriesFileTaskOptions & {
  owner: string
  target: SeriesWithCourses | null
  newSeriesOrder: number
  createReleases: boolean
}

/**
 * Replaces the destination's courses, creating the series if needed. If the import fails or is cancelled before
 * the series update, it attempts to remove newly created projects. If the update may have committed, it keeps
 * the projects the series may reference. After a successful update, it reports any old projects that cleanup could not remove.
 */
export async function importCourseSeriesFile(
  archive: SeriesArchive,
  options: ImportOptions
): Promise<{ series: TutorialCourse; retainedProjects: string[] }> {
  const { target, owner, createReleases, signal } = options
  const { kind, title, description } = archive.series
  if (target != null && (target.series.owner !== owner || target.series.kind !== kind)) {
    throw new DefaultException({
      en: 'Choose one of your own series of the same course type.',
      zh: '请选择自己拥有且课程类型相同的系列。'
    })
  }
  // The series and the projects shown for removal were read separately.
  if (
    target != null &&
    !isEqual(
      target.series.courses,
      target.courses.map((course) => stringifyProjectFullName(course.owner, course.name))
    )
  ) {
    throw new DefaultException({
      en: 'The courses in the destination series changed. Reopen the import to review its current contents.',
      zh: '目标系列的课程已变化，请重新打开导入窗口核对当前课程。'
    })
  }
  signal?.throwIfAborted()
  const total = archive.projects.length + archive.courses.length
  const filesToSave = ({ metadata, files }: ProjectSerialized) => ({ ...files, ...createAIDescriptionFiles(metadata) })
  const totalFiles =
    kind === 'playground'
      ? archive.courses.reduce((count, { project }) => count + Object.keys(filesToSave(project)).length, 0)
      : 0
  let completed = 0
  let uploadedFiles = 0
  function reportUpload() {
    options.onProgress?.({
      step: 'upload',
      done: completed,
      total,
      files: totalFiles > 0 ? { done: uploadedFiles, total: totalFiles } : null
    })
  }
  reportUpload()
  const thumbnail = await saveFile(archive.series.thumbnail ?? defaultCourseThumbnail, { signal })
  const fields = {
    title,
    description,
    thumbnail,
    order: target?.series.order ?? archive.series.order ?? options.newSeriesOrder
  }
  const createdCourses: ImportedProject[] = []
  const createdExamples: ImportedProject[] = []
  let unconfirmedCourse: string | null = null
  // A suffix chosen for a collision should not take a name explicitly requested later in the file.
  const requestedNames = new Set([
    ...archive.projects.map(({ name }) => name.toLowerCase()),
    ...archive.courses.flatMap(({ name }) => (name == null ? [] : [name.toLowerCase()]))
  ])
  async function create(
    serialized: ProjectSerialized,
    type: ProjectType,
    base: string,
    publish: boolean,
    generated = false
  ) {
    const { metadata } = serialized
    const files = filesToSave(serialized)
    const previousFiles = uploadedFiles
    const fileCount = Object.keys(files).length
    let reportingFiles = true
    const reporter =
      type === ProjectType.PlaygroundCourse && fileCount > 0 && options.onProgress != null
        ? new ProgressReporter(({ percentage }) => {
            if (!reportingFiles || signal?.aborted) return
            const done = previousFiles + Math.round(fileCount * percentage)
            if (done === uploadedFiles) return
            uploadedFiles = done
            reportUpload()
          })
        : undefined
    const [{ fileCollection }, thumbnail] = await Promise.all([
      saveFiles(files, signal, reporter),
      metadata.thumbnail == null ? '' : saveFile(metadata.thumbnail, { signal })
    ]).finally(() => {
      // Sibling uploads can still finish after an upload has failed.
      reportingFiles = false
    })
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
          const release = await createProjectRelease(project.owner, project.name, {
            name: releaseName,
            description: `Imported from course series "${title}"`,
            expectedProjectRevision: project.revision
          })
          record.revision = release.projectRevision
        } catch (error) {
          if (requestRejected(error)) throw error
          const current = await getProject(project.owner, project.name)
          if (current.id !== project.id || current.latestRelease?.name !== releaseName) throw error
          // The release advances the revision once. A later edit belongs to its author, even if we lost the response.
          if (current.revision === project.revision + 1) record.revision = current.revision
        }
        record.releaseCount++
      }
      return record
    }
  }

  signal?.throwIfAborted()
  let destination: TutorialCourse
  if (target != null) destination = target.series
  else {
    try {
      destination = await addTutorialCourse({ ...fields, kind, courses: [] })
    } catch (error) {
      if (requestRejected(error)) throw error
      throw new ActionException(error, {
        en: 'Could not confirm creation of the empty destination series. Check your series before importing again.',
        zh: '无法确认目标空系列是否已创建。请先检查系列列表再决定是否重新导入。'
      })
    }
  }

  let imported: TutorialCourse
  let commitUncertain = false
  try {
    const examples = new Map<string, ImportedProject>()
    for (const item of archive.projects) {
      signal?.throwIfAborted()
      examples.set(exampleKey(item), await create(item.project, ProjectType.Game, item.name, true))
      completed++
      reportUpload()
    }
    const courseFullNames: string[] = []
    for (const course of archive.courses) {
      signal?.throwIfAborted()
      const project = kind === 'guided' ? await rewriteGuidedExample(course.project, examples, signal) : course.project
      const type = courseProjectTypes[kind]
      const name = course.name ?? `course-${destination.id}-${courseFullNames.length + 1}`
      const created = await create(project, type, name, createReleases, course.name == null)
      courseFullNames.push(stringifyProjectFullName(created.owner, created.name))
      completed++
      reportUpload()
    }
    let offset = 0
    const units = archive.units.map(({ title, courseCount }) => {
      const start = offset
      offset += courseCount
      return { id: nanoid(), title, courses: courseFullNames.slice(start, offset) }
    })
    const params = { ...fields, courses: courseFullNames, units }
    const beforeWrite = await getTutorialCourse(destination.id, signal)
    if (!unchanged(destination, beforeWrite)) {
      throw new DefaultException({
        en: 'The destination series changed during the import. Review its current contents and try again.',
        zh: '目标系列在导入期间发生变化。请检查当前内容后重试。'
      })
    }
    signal?.throwIfAborted()
    options.onProgress?.({ step: 'commit', done: 0, total: 0, files: null })
    // From this point a cancelled import could leave the series pointing to projects that rollback would delete.
    try {
      imported = await updateTutorialCourse(destination.id, params)
    } catch (error) {
      if (requestRejected(error)) throw error
      // A failed response can arrive after the write. Only the complete expected series confirms the commit.
      commitUncertain = true
      const current = await getTutorialCourse(destination.id)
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
    options.onProgress?.({ step: 'undo', done: 0, total: 1, files: null })
    const kept = await removeProjects(createdCourses)
    if (unconfirmedCourse != null) kept.push(unconfirmedCourse)
    // A retained Guided course may still link to its imported Game. Undo the dependents first.
    if (kept.length === 0) kept.push(...(await removeProjects(createdExamples)))
    else kept.push(...createdExamples.map(({ owner, name }) => `${owner}/${name}`))
    if (target == null) {
      try {
        const fresh = await getTutorialCourse(destination.id)
        if (unchanged(destination, fresh)) await deleteTutorialCourse(destination.id)
        else kept.push(`series ${destination.id}`)
      } catch (cleanupError) {
        if (!apiError(cleanupError, ApiExceptionCode.errorNotFound)) kept.push(`series ${destination.id}`)
      }
    }
    if (kept.length === 0) {
      options.onProgress?.({ step: 'undo', done: 1, total: 1, files: null })
      // Different transports can reject differently on abort. Once cleanup is complete, report the original cancellation.
      if (!(error instanceof ActionException)) signal?.throwIfAborted()
      throw error
    }
    throw new ActionException(error, {
      en: `Import stopped. These items were kept: ${kept.join(', ')}. Check them before importing again.`,
      zh: `导入已停止。以下内容已保留：${kept.join('、')}。请先检查再决定是否重新导入。`
    })
  }
  if (target?.courses.length) options.onProgress?.({ step: 'cleanup', done: 0, total: 0, files: null })
  return { series: imported, retainedProjects: await removeProjects(target?.courses ?? []) }
}

function exampleKey({ owner, name }: ProjectAddress) {
  return `${owner}/${name}`.toLowerCase()
}

// Match only the project identity, so the path within the editor, query and hash survive a move.
const editorProjectPrefix = /^\/editor\/([^/?#]+)\/([^/?#]+)/

export function getGuidedExample(entrypoint: string): ProjectAddress | null {
  const match = editorProjectPrefix.exec(entrypoint)
  if (match == null) return null
  try {
    return { owner: decodeURIComponent(match[1]), name: decodeURIComponent(match[2]) }
  } catch {
    // An unfinished draft can contain an incomplete escape in its starting path.
    return null
  }
}

export async function rewriteGuidedExample(
  project: ProjectSerialized,
  copies: ReadonlyMap<string, ProjectAddress>,
  signal?: AbortSignal
): Promise<ProjectSerialized> {
  const course = new GuidedCourseProject()
  try {
    await course.loadFiles(project.files, signal)
    const source = getGuidedExample(course.entrypoint)
    if (source == null) return project
    // The archive reader requires a sample for every referenced editor project.
    const target = copies.get(exampleKey(source))!
    const prefix = `/editor/${encodeURIComponent(target.owner)}/${encodeURIComponent(target.name)}`
    const entrypoint = course.entrypoint.replace(editorProjectPrefix, () => prefix)
    if (entrypoint === course.entrypoint) return project
    course.setEntrypoint(entrypoint)
    return { ...project, files: { ...project.files, 'index.json': course.exportFiles()['index.json'] } }
  } finally {
    course.dispose()
  }
}

function addExample(examples: Map<string, ProjectAddress>, entrypoint: string) {
  const address = getGuidedExample(entrypoint)
  if (address != null && !examples.has(exampleKey(address))) examples.set(exampleKey(address), address)
}

function readEntry(entries: Unzipped, path: string) {
  if (!Object.hasOwn(entries, path))
    throw new DefaultException({ en: `Missing file: ${path}`, zh: `缺少文件：${path}` })
  return entries[path]
}
