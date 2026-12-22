/**
 * @file Xbp file related helper
 * @desc load-from & export-to xbp file
 * Xbp file is a zip file with a specific structure that contains
 * metadata and files for a Builder project.
 * https://github.com/goplus/builder/issues/464
 */

import { zip, unzip, type Zippable } from '@/utils/zip'
import { filename } from '@/utils/path'
import { ProjectType } from '@/apis/project'
import type { ProjectMetadata, ProjectSerialized } from '../project'
import { File as LazyFile, type Files as LazyFiles } from './file'
import { fromPortableLayout, toPortableLayout } from './portable-layout'

/** Helpers for loading project from or saving project to xbp files. */
export class XbpHelpers {
  load(file: globalThis.File): Promise<ProjectSerialized> {
    return load(file)
  }
  save(project: ProjectSerialized, signal?: AbortSignal) {
    return saveProject(project, signal)
  }
}

export const xbpHelpers = new XbpHelpers()

export async function load(xbpFile: File) {
  const unzipped = await unzip(new Uint8Array(await xbpFile.arrayBuffer()))
  const files: LazyFiles = Object.fromEntries(
    Object.entries(unzipped).map(([path, bytes]) => [path, new LazyFile(filename(path), async () => bytes.buffer)])
  )
  return fromPortableLayout(files, ProjectType.Game)
}

export async function save(metadata: ProjectMetadata, files: LazyFiles, signal?: AbortSignal) {
  return saveProject({ metadata, files }, signal)
}

async function saveProject(project: ProjectSerialized, signal?: AbortSignal) {
  const zippable: Zippable = {}
  await Promise.all(
    Object.entries(toPortableLayout(project)).map(async ([path, file]) => {
      if (file != null) zippable[path] = new Uint8Array(await file.arrayBuffer(signal))
    })
  )
  const zipped = await zip(zippable, { level: 6, signal })
  return new File([zipped], (project.metadata.displayName || 'Untitled') + '.xbp')
}
