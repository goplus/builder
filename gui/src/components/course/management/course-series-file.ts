import { z } from 'zod'
import {
  courseSeriesDescriptionMaxLength,
  courseSeriesTitleMaxLength,
  courseSeriesUnitTitleMaxLength,
  type CourseSeriesDetail
} from '@/apis/course-series'
import { ProjectType, projectNameMaxLength } from '@/apis/project'
import { cloudHelpers, createFileWithUniversalUrl } from '@/models/common/cloud'
import { File as LazyFile } from '@/models/common/file'
import { xbpHelpers } from '@/models/common/xbp'
import { GuidedCourseProject, readGuidedCourseConfig } from '@/models/guided-course/project'
import { PlaygroundCourseProject } from '@/models/playground-course/project'
import type { ProjectSerialized } from '@/models/project'
import { ActionException, Cancelled, DefaultException } from '@/utils/exception'
import { getExtFromMime } from '@/utils/file'
import { extname, filename, validatePathSegment } from '@/utils/path'
import { unzip, zip, type Unzipped, type Zippable } from '@/utils/zip'
import { getGuidedExample } from './course-series-examples'
import { courseProjectTypes } from './kind'

const manifestFile = 'course-series.json'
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
type ProjectAddress = { owner: string; name: string }

export type SeriesArchive = {
  series: Omit<Manifest['courseSeries'], 'thumbnail'> & { thumbnail: LazyFile | null }
  courses: Array<{ name?: string; project: ProjectSerialized }>
  units: Manifest['units']
  /** Sample Game projects opened by Guided lessons, identified by the address in the original entrypoint. */
  projects?: Array<ProjectAddress & { project: ProjectSerialized }>
}

function addressKey({ owner, name }: ProjectAddress) {
  return (owner + '/' + name).toLowerCase()
}

function checkType(project: ProjectSerialized, expected: ProjectType, label: string) {
  if (project.metadata.type !== expected)
    throw new DefaultException({
      en: `Expected a ${expected} project in ${label}`,
      zh: `${label} 中的项目应为 ${expected} 类型`
    })
}

function addExample(examples: Map<string, ProjectAddress>, entrypoint: string) {
  const address = getGuidedExample(entrypoint)
  if (address != null && !examples.has(addressKey(address))) examples.set(addressKey(address), address)
}

export async function exportCourseSeriesFile(
  series: CourseSeriesDetail,
  signal?: AbortSignal,
  onProgress?: (completed: number, total: number) => void
): Promise<globalThis.File> {
  signal?.throwIfAborted()
  onProgress?.(0, series.courses.length)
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
    units: series.units.map((unit) => ({ title: unit.title, courseCount: unit.courseIDs.length })),
    projects: []
  }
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
    onProgress?.(completed, series.courses.length + examples.size)
  }
  for (const [index, course] of series.courses.entries()) {
    signal?.throwIfAborted()
    const project = await cloudHelpers.load(course.owner, course.name, false, signal)
    checkType(project, courseProjectTypes[series.kind], course.name)
    if (series.kind === 'guided') addExample(examples, (await readGuidedCourseConfig(project.files, signal)).entrypoint)
    const path = `courses/${index}.xbp`
    await writeProject(path, project)
    manifest.courses.push({ owner: course.owner, name: course.name, path })
  }
  for (const address of examples.values()) {
    const project = await cloudHelpers.load(address.owner, address.name, true, signal)
    checkType(project, ProjectType.Game, address.owner + '/' + address.name)
    const path = `projects/${manifest.projects.length}.xbp`
    await writeProject(path, project)
    manifest.projects.push({ ...address, path })
  }
  entries[manifestFile] = new TextEncoder().encode(JSON.stringify(manifest))
  // Each XBP is already compressed.
  signal?.throwIfAborted()
  const bytes = await zip(entries, { level: 0, signal })
  return new globalThis.File([bytes], series.title + '.xbcs.zip', { type: 'application/zip' })
}

function readEntry(entries: Unzipped, path: string) {
  if (!Object.hasOwn(entries, path))
    throw new DefaultException({ en: `Missing file: ${path}`, zh: `缺少文件：${path}` })
  return entries[path]
}

export async function readCourseSeriesFile(file: globalThis.File, signal?: AbortSignal): Promise<SeriesArchive> {
  try {
    signal?.throwIfAborted()
    const bytes = new Uint8Array(await file.arrayBuffer())
    signal?.throwIfAborted()
    const entries = await unzip(bytes, { signal })
    const raw = JSON.parse(new TextDecoder().decode(readEntry(entries, manifestFile)))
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
    const usedPaths = new Set([manifestFile])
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
    const serializedExamples: NonNullable<SeriesArchive['projects']> = []
    for (const { owner, name, path } of projects) {
      if (!expectedExamples.delete(addressKey({ owner, name })))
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
