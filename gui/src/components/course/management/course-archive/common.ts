import { z } from 'zod'
import { DefaultException } from '@/utils/exception'
import { filename, validatePathSegment } from '@/utils/path'
import type { Unzipped } from '@/utils/zip'
import type { CourseKind } from '@/apis/course'
import { projectNameMaxLength, type ProjectType } from '@/apis/project'
import { File } from '@/models/common/file'
import { xbpHelpers } from '@/models/common/xbp'
import type { ProjectSerialized } from '@/models/project'

export type ProjectAddress = { owner: string; name: string }

export type CourseArchive = {
  course: { kind: CourseKind; title: string; description: string; order?: number; thumbnail: File | null }
  lessons: Array<{ name?: string; project: ProjectSerialized }>
  units: Array<{ title: string; lessonCount: number }>
  /** Sample Game projects opened by Guided lessons, identified by their original addresses. */
  projects: Array<ProjectAddress & { project: ProjectSerialized }>
}

export type CourseArchiveReader = {
  manifestFileName: string
  extension: string
  version: number
  read(manifest: unknown, entries: Unzipped, signal?: AbortSignal): Promise<CourseArchive>
}

export type CourseArchiveForExport = Omit<CourseArchive, 'lessons' | 'projects'> & {
  lessons: AsyncIterable<ProjectAddress & { project: ProjectSerialized }>
  /** Sample projects may be discovered while reading lessons, so consume lessons first. */
  projects: AsyncIterable<ProjectAddress & { project: ProjectSerialized }>
}

export type CourseArchiveWriter = {
  write(
    archive: CourseArchiveForExport,
    options?: { signal?: AbortSignal; onPack?: () => void }
  ): Promise<globalThis.File>
}

export const archivePath = z
  .string()
  .refine((path) => !path.includes('\\') && path.split('/').every((part) => validatePathSegment(part) == null))

export const archiveProjectName = z
  .string()
  .min(1)
  .max(projectNameMaxLength)
  .regex(/^[\w-]+$/)

export function readEntry(entries: Unzipped, path: string) {
  if (!Object.hasOwn(entries, path))
    throw new DefaultException({ en: `Missing file: ${path}`, zh: `缺少文件：${path}` })
  return entries[path]
}

export function createEntryReader(entries: Unzipped, manifestFileName: string) {
  const usedPaths = new Set([manifestFileName])
  function take(path: string) {
    if (usedPaths.has(path)) throw new DefaultException({ en: `Repeated file: ${path}`, zh: `文件重复：${path}` })
    usedPaths.add(path)
    return readEntry(entries, path)
  }
  return {
    file(path: string, name = filename(path)) {
      const data = take(path)
      return new File(name, async () => data.slice().buffer)
    },
    async xbp(path: string, signal?: AbortSignal) {
      signal?.throwIfAborted()
      const project = await xbpHelpers.load(new globalThis.File([take(path)], filename(path)))
      signal?.throwIfAborted()
      return project
    }
  }
}

export function checkType(project: ProjectSerialized, expected: ProjectType, label: string) {
  if (project.metadata.type !== expected)
    throw new DefaultException({
      en: `Expected a ${expected} project in ${label}`,
      zh: `${label} 中的项目应为 ${expected} 类型`
    })
}

export function exampleKey({ owner, name }: ProjectAddress) {
  return `${owner}/${name}`.toLowerCase()
}

// Match only the project identity, so the path within the editor, query and hash survive a move.
export const editorProjectPrefix = /^\/editor\/([^/?#]+)\/([^/?#]+)/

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

export function addExample(examples: Map<string, ProjectAddress>, entrypoint: string) {
  const address = getGuidedExample(entrypoint)
  if (address != null && !examples.has(exampleKey(address))) examples.set(exampleKey(address), address)
}
