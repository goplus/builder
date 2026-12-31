import { z } from 'zod'
import { DefaultException } from '@/utils/exception'
import { stripExt } from '@/utils/path'
import { courseDescriptionMaxLength, courseTitleMaxLength, courseUnitTitleMaxLength } from '@/apis/course'
import { parseProjectFullName, projectDisplayNameMaxLength } from '@/apis/project'
import { extractAIDescription } from '@/models/common'
import { fromConfig, fromText, type Files } from '@/models/common/file'
import { defaultProjectMetadata } from '@/models/project'
import { mainLessonFilePath } from '@/models/playground-lesson/project'
import { lessonProjectTypes } from '../kind'
import { archivePath, archiveProjectName, createEntryReader, type CourseArchiveReader } from './common'

const manifestFileName = 'course-series.json'
const format = 'xbuilder-course-series'
const version = 3
const thumbnailSchema = z.object({ path: archivePath })
const guidedContent = z.object({ entrypoint: z.string(), prompt: z.string() })
const projectAddress = z
  .string()
  .regex(/^[^/]+\/[^/]+$/)
  .transform((fullName) => {
    const { owner, project: name } = parseProjectFullName(fullName)
    return { owner, name }
  })
  .pipe(z.object({ owner: z.string().min(1), name: archiveProjectName }))
const manifestSchema = z.object({
  format: z.literal(format),
  version: z.literal(version),
  courseSeries: z.object({
    kind: z.enum(['guided', 'playground']).default('guided'),
    title: z.string().min(1).max(courseTitleMaxLength),
    description: z.string().max(courseDescriptionMaxLength),
    thumbnail: thumbnailSchema
  }),
  courses: z.array(
    z.object({
      title: z.string().min(1),
      thumbnail: thumbnailSchema,
      content: guidedContent.optional(),
      files: archivePath.optional()
    })
  ),
  units: z
    .array(
      z.object({ title: z.string().min(1).max(courseUnitTitleMaxLength), courseCount: z.number().int().nonnegative() })
    )
    .default([]),
  projects: z.array(z.object({ fullName: projectAddress, path: archivePath })).default([])
})

export const reader: CourseArchiveReader = {
  manifestFileName,
  extension: 'xbcs.zip',
  version,
  async read(manifest, entries, signal) {
    const { courseSeries, courses, units, projects } = manifestSchema.parse(manifest)
    const { kind, title, description } = courseSeries
    const archive = createEntryReader(entries, manifestFileName)
    const thumbnail = archive.file(courseSeries.thumbnail.path)
    const entryNames = Object.keys(entries)
    const lessons = []
    for (const lesson of courses) {
      signal?.throwIfAborted()
      let files: Files
      if (kind === 'guided') {
        if (lesson.content == null) {
          throw new DefaultException({
            en: `Missing Guided lesson content: ${lesson.title}`,
            zh: `引导式课缺少内容：${lesson.title}`
          })
        }
        const { entrypoint, prompt } = lesson.content
        files = { 'index.json': fromConfig('index.json', { entrypoint }), 'prompt.md': fromText('prompt.md', prompt) }
      } else {
        if (lesson.files == null) {
          throw new DefaultException({
            en: `Missing Playground lesson files: ${lesson.title}`,
            zh: `目标式课缺少文件：${lesson.title}`
          })
        }
        const prefix = lesson.files + '/'
        files = Object.fromEntries(
          entryNames
            .filter((path) => path.startsWith(prefix) && !path.endsWith('/'))
            .map((path) => {
              const relativePath = archivePath.parse(path.slice(prefix.length))
              if (
                relativePath === mainLessonFilePath ||
                relativePath === '__proto__' ||
                relativePath === 'builder-meta.json' ||
                stripExt(relativePath) === 'builder-thumbnail'
              ) {
                throw new DefaultException({
                  en: `Invalid lesson file path: ${relativePath}`,
                  zh: `无效的课文件路径：${relativePath}`
                })
              }
              if (relativePath === 'main_course.gox')
                return [mainLessonFilePath, archive.file(path, mainLessonFilePath)]
              return [relativePath, archive.file(path)]
            })
        )
      }
      const metadata = {
        ...defaultProjectMetadata,
        type: lessonProjectTypes[kind],
        displayName: [...lesson.title.trim()].slice(0, projectDisplayNameMaxLength).join('').trimEnd(),
        thumbnail: archive.file(lesson.thumbnail.path),
        ...(await extractAIDescription(files))
      }
      lessons.push({ project: { metadata, files } })
    }
    const serializedProjects = []
    for (const { fullName, path } of projects) {
      serializedProjects.push({ ...fullName, project: await archive.xbp(path, signal) })
    }
    return {
      course: { kind, title, description, thumbnail },
      lessons,
      units: units.map(({ title, courseCount }) => ({ title, lessonCount: courseCount })),
      projects: serializedProjects
    }
  }
}
