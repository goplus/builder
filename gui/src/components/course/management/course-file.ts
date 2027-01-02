import { isEqual } from 'lodash'
import { nanoid } from 'nanoid'
import { ActionException, Cancelled, capture, DefaultException } from '@/utils/exception'
import { ProgressReporter } from '@/utils/progress'
import { unzip } from '@/utils/zip'
import { ApiException, ApiExceptionCode } from '@/apis/common/exception'
import { addCourse, deleteCourse, getCourse, listSignedInUserCourses, updateCourse, type Course } from '@/apis/course'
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
  type ProjectRecordData
} from '@/apis/project'
import { createProjectRelease } from '@/apis/project-release'
import { FS } from '@/models/common/fs'
import { createAIDescriptionFiles } from '@/models/common'
import type { CloudStorage } from '@/stores/cloud'
import { createFileWithUniversalUrl, saveFile, saveFiles } from '@/models/common/cloud/file'
import { GuidedLessonProject } from '@/models/guided-lesson/project'
import { PlaygroundLessonProject } from '@/models/playground-lesson/project'
import { generateReleaseName } from '@/models/common/cloud/storage'
import { cloudKey, type ProjectSerialized } from '@/models/project'
import type { CourseWithLessons } from '@/stores/course'
import { defaultCourseThumbnail } from '@/components/project/common/default-course-thumbnail'
import { lessonProjectTypes } from './kind'
import {
  addExample,
  checkType,
  editorProjectPrefix,
  exampleKey,
  getGuidedExample,
  readEntry,
  type CourseArchive,
  type ProjectAddress
} from './course-archive/common'
import { reader as v3 } from './course-archive/v3'
import { reader as v4, writer as defaultWriter } from './course-archive/v4'

export { getGuidedExample, type CourseArchive } from './course-archive/common'

const readers = [v3, v4]
const manifestFileNames = [...new Set(readers.map((reader) => reader.manifestFileName))]
export const courseArchiveExtensions = [...new Set(readers.map((reader) => reader.extension))]

export async function exportCourseFile(
  cloudStorage: CloudStorage,
  course: Course,
  { signal, onProgress }: CourseFileTaskOptions = {}
): Promise<globalThis.File> {
  signal?.throwIfAborted()
  onProgress?.({ step: 'read', done: 0, total: 0, files: null })
  onProgress?.({ step: 'download', done: 0, total: course.lessons.length, files: null })
  const thumbnail = course.thumbnail ? createFileWithUniversalUrl(course.thumbnail) : null
  const examples = new Map<string, ProjectAddress>()
  let completed = 0
  function reportDownload() {
    completed++
    onProgress?.({
      step: 'download',
      done: completed,
      total: course.lessons.length + examples.size,
      files: null
    })
  }
  async function* loadLessons() {
    for (const fullName of course.lessons) {
      const { owner, project: name } = parseProjectFullName(fullName)
      signal?.throwIfAborted()
      const cloudRecord = await cloudStorage.open(owner, name, signal)
      const project = await cloudRecord.read({ version: 'current' })
      checkType(project, lessonProjectTypes[course.kind], name)
      if (course.kind === 'guided') {
        const lessonProject = new GuidedLessonProject(new FS(), cloudKey(cloudRecord.data.id))
        try {
          await lessonProject.load(project, signal)
          addExample(examples, lessonProject.entrypoint)
        } finally {
          lessonProject.dispose()
        }
      }
      yield { owner, name, project }
      reportDownload()
    }
  }
  async function* loadProjects() {
    for (const address of examples.values()) {
      signal?.throwIfAborted()
      const cloudRecord = await cloudStorage.open(address.owner, address.name, signal)
      const project = await cloudRecord.read()
      checkType(project, ProjectType.Game, address.owner + '/' + address.name)
      yield { ...address, project }
      reportDownload()
    }
  }

  return defaultWriter.write(
    {
      course: {
        kind: course.kind,
        title: course.title,
        description: course.description,
        order: course.order,
        thumbnail
      },
      units: course.units.map((unit) => ({ title: unit.title, lessonCount: unit.lessons.length })),
      lessons: loadLessons(),
      projects: loadProjects()
    },
    { signal, onPack: () => onProgress?.({ step: 'pack', done: 0, total: 0, files: null }) }
  )
}

export type CourseFileStep = 'read' | 'check' | 'download' | 'pack' | 'upload' | 'commit' | 'cleanup' | 'undo'
export type CourseFileProgress = {
  step: CourseFileStep
  /** Items of this step done, out of total. A total of 0 means the step is not counted. */
  done: number
  total: number
  /** Files saved during Playground lesson uploads. */
  files: { done: number; total: number } | null
}

type CourseFileTaskOptions = {
  signal?: AbortSignal
  onProgress?: (progress: CourseFileProgress) => void
}

/** Reads and checks the archive before anything is written to the destination. */
export async function readCourseFile(
  file: globalThis.File,
  { signal, onProgress }: CourseFileTaskOptions = {}
): Promise<CourseArchive> {
  try {
    signal?.throwIfAborted()
    const bytes = new Uint8Array(await file.arrayBuffer())
    signal?.throwIfAborted()
    const entries = await unzip(bytes, { signal })
    onProgress?.({ step: 'check', done: 0, total: 0, files: null })

    const manifests = manifestFileNames.filter((name) => Object.hasOwn(entries, name))
    if (manifests.length > 1) {
      throw new DefaultException({ en: 'Multiple course manifests', zh: '课程文件包含多份清单' })
    }
    const [fileName] = manifests
    const manifest = fileName == null ? null : JSON.parse(new TextDecoder().decode(readEntry(entries, fileName)))
    const reader = readers.find(
      ({ manifestFileName, version }) => manifestFileName === fileName && version === manifest?.version
    )
    if (reader == null) {
      throw new DefaultException({ en: 'Unsupported course file format', zh: '不支持的课程文件格式' })
    }
    const archive = await reader.read(manifest, entries, signal)
    await checkArchive(archive, signal)
    return archive
  } catch (cause) {
    signal?.throwIfAborted()
    if (cause instanceof DefaultException || cause instanceof Cancelled) throw cause
    throw new ActionException(cause, { en: 'Invalid course file', zh: '无效的课程文件' })
  }
}

async function checkArchive({ course, lessons, units, projects }: CourseArchive, signal?: AbortSignal) {
  if (units.length > 0 && units.reduce((sum, unit) => sum + unit.lessonCount, 0) !== lessons.length) {
    throw new DefaultException({
      en: 'The total number of lessons across all units doesn’t match the course total.',
      zh: '各单元的课数之和与课程总课数不一致。'
    })
  }
  const expectedExamples = new Map<string, ProjectAddress>()
  for (const [index, { project }] of lessons.entries()) {
    signal?.throwIfAborted()
    checkType(project, lessonProjectTypes[course.kind], project.metadata.displayName || `#${index + 1}`)
    const model = course.kind === 'guided' ? new GuidedLessonProject(new FS()) : new PlaygroundLessonProject(new FS())
    try {
      // Validate through the editor model while keeping all original project files.
      await model.load(project, signal)
      if (model instanceof GuidedLessonProject) addExample(expectedExamples, model.entrypoint)
    } finally {
      model.dispose()
    }
  }
  for (const { owner, name, project } of projects) {
    if (!expectedExamples.delete(exampleKey({ owner, name }))) {
      throw new DefaultException({
        en: `Unexpected sample project ${owner}/${name}`,
        zh: `课程未引用此示例项目，或清单中重复列出了它：${owner}/${name}`
      })
    }
    checkType(project, ProjectType.Game, `${owner}/${name}`)
  }
  if (expectedExamples.size > 0) {
    const missing = [...expectedExamples.values()].map(({ owner, name }) => owner + '/' + name).join(', ')
    throw new DefaultException({ en: `Missing sample projects: ${missing}`, zh: `缺少示例项目：${missing}` })
  }
  signal?.throwIfAborted()
}

function apiError(error: unknown, code: ApiExceptionCode) {
  return error instanceof ApiException && error.code === code
}

function requestRejected(error: unknown) {
  return error instanceof ApiException && error.code >= 40000 && error.code < 50000
}

function courseFields({ title, description, thumbnail, order, units, lessons }: Course) {
  return { title, description, thumbnail, order, units, lessons }
}

function unchanged(before: Course, after: Course) {
  return before.updatedAt === after.updatedAt && isEqual(courseFields(before), courseFields(after))
}

type ImportedProject = Pick<ProjectRecordData, 'owner' | 'name' | 'id' | 'revision' | 'releaseCount'>

/** Check identity, edits, and course membership before cleanup. The subsequent delete is unconditional. */
async function removeProjects(projects: (ImportedProject & { updatedAt?: string })[]) {
  if (projects.length === 0) return []
  const referenced = new Set<string>()
  try {
    for (let pageIndex = 1; ; pageIndex++) {
      const pageSize = 100
      const { data, total } = await listSignedInUserCourses({ pageIndex, pageSize })
      for (const course of data) for (const fullName of course.lessons) referenced.add(fullName)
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
      capture(error, 'Failed to remove a project during course import cleanup')
    }
    kept.push(`${project.owner}/${project.name}`)
  }
  return kept
}

type ImportOptions = CourseFileTaskOptions & {
  owner: string
  target: CourseWithLessons | null
  newCourseOrder: number
  createReleases: boolean
}

/**
 * Replaces the destination's lessons, creating the course if needed. If the import fails or is cancelled before
 * the course update, it attempts to remove newly created projects. If the update may have committed, it keeps
 * the projects the course may reference. After a successful update, it reports any old projects that cleanup could not remove.
 */
export async function importCourseFile(
  archive: CourseArchive,
  options: ImportOptions
): Promise<{ course: Course; retainedProjects: string[] }> {
  const { target, owner, createReleases, signal } = options
  const { kind, title, description } = archive.course
  if (target != null && (target.course.owner !== owner || target.course.kind !== kind)) {
    throw new DefaultException({
      en: 'Choose one of your own courses of the same type.',
      zh: '请选择你自己的同类型课程。'
    })
  }
  // The course and the projects shown for removal were read separately.
  if (
    target != null &&
    !isEqual(
      target.course.lessons,
      target.lessons.map((lesson) => stringifyProjectFullName(lesson.owner, lesson.name))
    )
  ) {
    throw new DefaultException({
      en: 'The lessons in the destination course changed. Reopen the import to review its current contents.',
      zh: '目标课程的目录已发生变化，请重新打开导入窗口核对。'
    })
  }
  signal?.throwIfAborted()
  const total = archive.projects.length + archive.lessons.length
  const filesToSave = ({ metadata, files }: ProjectSerialized) => ({ ...files, ...createAIDescriptionFiles(metadata) })
  const totalFiles =
    kind === 'playground'
      ? archive.lessons.reduce((count, { project }) => count + Object.keys(filesToSave(project)).length, 0)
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
  const thumbnail = await saveFile(archive.course.thumbnail ?? defaultCourseThumbnail, { signal })
  const fields = {
    title,
    description,
    thumbnail,
    order: target?.course.order ?? archive.course.order ?? options.newCourseOrder
  }
  const createdLessons: ImportedProject[] = []
  const createdExamples: ImportedProject[] = []
  let unconfirmedLesson: string | null = null
  let unconfirmedExample: string | null = null
  // A suffix chosen for a collision should not take a name explicitly requested later in the file.
  const requestedNames = new Set([
    ...archive.projects.map(({ name }) => name.toLowerCase()),
    ...archive.lessons.flatMap(({ name }) => (name == null ? [] : [name.toLowerCase()]))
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
      type === ProjectType.PlaygroundLesson && fileCount > 0 && options.onProgress != null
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
      let project: ProjectRecordData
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
        if (type === ProjectType.Game) unconfirmedExample = `${owner}/${name}`
        else unconfirmedLesson = `${owner}/${name}`
        throw error
      }
      const record: ImportedProject = {
        id: project.id,
        owner: project.owner,
        name: project.name,
        revision: project.revision,
        releaseCount: project.releaseCount
      }
      if (type === ProjectType.Game) createdExamples.push(record)
      else createdLessons.push(record)
      signal?.throwIfAborted()
      if (publish) {
        // TODO: Migrate project creation and publishing to CloudStorage and CloudRecord.
        // Keep the release name available to verify an uncertain response before rollback.
        const releaseName = generateReleaseName()
        try {
          const release = await createProjectRelease(project.owner, project.name, {
            name: releaseName,
            description: `Imported from course "${title}"`,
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
  let destination: Course
  if (target != null) destination = target.course
  else {
    try {
      destination = await addCourse({ ...fields, kind, lessons: [] })
    } catch (error) {
      if (requestRejected(error)) throw error
      throw new ActionException(error, {
        en: 'Could not confirm creation of the empty destination course. Check your courses before importing again.',
        zh: '无法确认空课程是否已创建。请先检查课程列表，再决定是否重新导入。'
      })
    }
  }

  let imported: Course
  let commitUncertain = false
  try {
    const examples = new Map<string, ImportedProject>()
    for (const item of archive.projects) {
      signal?.throwIfAborted()
      examples.set(exampleKey(item), await create(item.project, ProjectType.Game, item.name, true))
      completed++
      reportUpload()
    }
    const lessonFullNames: string[] = []
    for (const lesson of archive.lessons) {
      signal?.throwIfAborted()
      const project = kind === 'guided' ? await rewriteGuidedExample(lesson.project, examples, signal) : lesson.project
      const type = lessonProjectTypes[kind]
      const name = lesson.name ?? `course-${destination.id}-${lessonFullNames.length + 1}`
      const created = await create(project, type, name, createReleases, lesson.name == null)
      lessonFullNames.push(stringifyProjectFullName(created.owner, created.name))
      completed++
      reportUpload()
    }
    let offset = 0
    const units = archive.units.map(({ title, lessonCount }) => {
      const start = offset
      offset += lessonCount
      return { id: nanoid(), title, lessons: lessonFullNames.slice(start, offset) }
    })
    const params = { ...fields, lessons: lessonFullNames, units }
    const beforeWrite = await getCourse(destination.id, signal)
    if (!unchanged(destination, beforeWrite)) {
      throw new DefaultException({
        en: 'The destination course changed during the import. Review its current contents and try again.',
        zh: '目标课程在导入期间发生变化。请检查当前内容后重试。'
      })
    }
    signal?.throwIfAborted()
    options.onProgress?.({ step: 'commit', done: 0, total: 0, files: null })
    // From this point a cancelled import could leave the course pointing to projects that rollback would delete.
    try {
      imported = await updateCourse(destination.id, params)
    } catch (error) {
      if (requestRejected(error)) throw error
      // A failed response can arrive after the write. Only the complete expected course confirms the commit.
      commitUncertain = true
      const current = await getCourse(destination.id)
      if (!isEqual(courseFields(current), params)) {
        // An unchanged destination confirms that our members were not installed. A different edit needs inspection.
        commitUncertain = !unchanged(destination, current)
        throw error
      }
      imported = current
    }
  } catch (error) {
    if (commitUncertain) {
      throw new ActionException(error, {
        en: `Could not confirm the import into course ${destination.id}. Its projects were kept. Check the course before importing again.`,
        zh: `无法确认课程 ${destination.id} 的导入结果，相关项目已保留。请先检查该课程，再决定是否重新导入。`
      })
    }
    options.onProgress?.({ step: 'undo', done: 0, total: 1, files: null })
    const kept = await removeProjects(createdLessons)
    if (unconfirmedLesson != null) kept.push(unconfirmedLesson)
    // A retained Guided lesson may still link to its imported Game. Undo the dependents first.
    if (kept.length === 0) kept.push(...(await removeProjects(createdExamples)))
    else kept.push(...createdExamples.map(({ owner, name }) => `${owner}/${name}`))
    if (unconfirmedExample != null) kept.push(unconfirmedExample)
    if (target == null) {
      try {
        const fresh = await getCourse(destination.id)
        if (unchanged(destination, fresh)) await deleteCourse(destination.id)
        else kept.push(`course ${destination.id}`)
      } catch (cleanupError) {
        if (!apiError(cleanupError, ApiExceptionCode.errorNotFound)) kept.push(`course ${destination.id}`)
      }
    }
    if (kept.length === 0) {
      options.onProgress?.({ step: 'undo', done: 1, total: 1, files: null })
      // Different transports can reject differently on abort. Once cleanup is complete, report the original cancellation.
      signal?.throwIfAborted()
      throw error
    }
    throw new ActionException(error, {
      en: `Import stopped. These items were kept: ${kept.join(', ')}. Check them before importing again.`,
      zh: `导入已停止。以下内容已保留：${kept.join('、')}。请先检查再决定是否重新导入。`
    })
  }
  if (target?.lessons.length) options.onProgress?.({ step: 'cleanup', done: 0, total: 0, files: null })
  return { course: imported, retainedProjects: await removeProjects(target?.lessons ?? []) }
}

export async function rewriteGuidedExample(
  project: ProjectSerialized,
  copies: ReadonlyMap<string, ProjectAddress>,
  signal?: AbortSignal
): Promise<ProjectSerialized> {
  const lessonProject = new GuidedLessonProject(new FS())
  try {
    await lessonProject.load(project, signal)
    const source = getGuidedExample(lessonProject.entrypoint)
    if (source == null) return project
    // The archive reader requires a sample for every referenced editor project.
    const target = copies.get(exampleKey(source))!
    const prefix = `/editor/${encodeURIComponent(target.owner)}/${encodeURIComponent(target.name)}`
    const entrypoint = lessonProject.entrypoint.replace(editorProjectPrefix, () => prefix)
    if (entrypoint === lessonProject.entrypoint) return project
    lessonProject.setEntrypoint(entrypoint)
    return { ...project, files: { ...project.files, 'index.json': lessonProject.export().files['index.json'] } }
  } finally {
    lessonProject.dispose()
  }
}
