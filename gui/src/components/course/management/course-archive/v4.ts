import { z } from 'zod'
import { getExtFromMime } from '@/utils/file'
import { extname } from '@/utils/path'
import { zip, type Zippable } from '@/utils/zip'
import { courseDescriptionMaxLength, courseTitleMaxLength, courseUnitTitleMaxLength } from '@/apis/course'
import { xbpHelpers } from '@/models/common/xbp'
import {
  archivePath,
  archiveProjectName,
  createEntryReader,
  type CourseArchiveForExport,
  type CourseArchiveReader,
  type CourseArchiveWriter
} from './common'

const manifestFileName = 'course.json'
const format = 'xbuilder-course'
const version = 4
const extension = 'xbc.zip'
const projectEntry = z.object({
  path: archivePath,
  owner: z.string().min(1).optional(),
  name: archiveProjectName.optional()
})
const exampleEntry = z.object({ path: archivePath, owner: z.string().min(1), name: archiveProjectName })
const manifestSchema = z.object({
  format: z.literal(format),
  version: z.literal(version),
  course: z.object({
    kind: z.enum(['guided', 'playground']),
    title: z.string().min(1).max(courseTitleMaxLength),
    description: z.string().max(courseDescriptionMaxLength),
    order: z.number().int().optional(),
    thumbnail: z.object({ path: archivePath }).nullable()
  }),
  lessons: z.array(projectEntry),
  units: z
    .array(
      z.object({
        title: z.string().min(1).max(courseUnitTitleMaxLength),
        lessonCount: z.number().int().nonnegative()
      })
    )
    .default([]),
  projects: z.array(exampleEntry).default([])
})
type Manifest = z.infer<typeof manifestSchema>

export const reader: CourseArchiveReader = {
  manifestFileName,
  extension,
  version,
  async read(manifest, entries, signal) {
    const { course, lessons, units, projects } = manifestSchema.parse(manifest)
    const reader = createEntryReader(entries, manifestFileName)
    const thumbnail = course.thumbnail == null ? null : reader.file(course.thumbnail.path)
    const serializedLessons = []
    for (const { name, path } of lessons) serializedLessons.push({ name, project: await reader.xbp(path, signal) })
    const serializedExamples = []
    for (const { owner, name, path } of projects) {
      serializedExamples.push({ owner, name, project: await reader.xbp(path, signal) })
    }
    return { course: { ...course, thumbnail }, lessons: serializedLessons, units, projects: serializedExamples }
  }
}

export const writer: CourseArchiveWriter = {
  async write({ course: { thumbnail, ...course }, units, lessons, projects }, { signal, onPack } = {}) {
    signal?.throwIfAborted()
    const entries: Zippable = {}
    const manifest: Manifest = {
      format,
      version,
      course: { ...course, thumbnail: null },
      lessons: [],
      units,
      projects: []
    }

    if (thumbnail != null) {
      const path = 'thumbnails/course' + (extname(thumbnail.name) || '.' + (getExtFromMime(thumbnail.type) ?? 'jpg'))
      entries[path] = new Uint8Array(await thumbnail.arrayBuffer(signal))
      manifest.course.thumbnail = { path }
    }

    async function writeProjects(projects: CourseArchiveForExport['projects'], directory: 'lessons' | 'projects') {
      for await (const { owner, name, project } of projects) {
        signal?.throwIfAborted()
        const path = `${directory}/${manifest[directory].length}.xbp`
        const xbp = await xbpHelpers.save(project, signal)
        entries[path] = new Uint8Array(await xbp.arrayBuffer())
        manifest[directory].push({ owner, name, path })
      }
    }

    await writeProjects(lessons, 'lessons')
    await writeProjects(projects, 'projects')
    onPack?.()
    signal?.throwIfAborted()
    entries[manifestFileName] = new TextEncoder().encode(JSON.stringify(manifest))
    // Each XBP is already compressed.
    const bytes = await zip(entries, { level: 0, signal })
    return new globalThis.File([bytes], course.title + `.${extension}`, { type: 'application/zip' })
  }
}
