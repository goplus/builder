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
import { projectMetadata, type PartialMetadata, type ProjectSerialized } from '../project'
import { File as LazyFile, type Files as LazyFiles } from './file'
import { readPortableProject, writePortableProject } from './portable-layout'

/** Helpers for loading project from or saving project to xbp files. */
export class XbpHelpers {
  load(file: globalThis.File): Promise<ProjectSerialized> {
    return load(file)
  }
  save({ metadata, files }: ProjectSerialized, signal?: AbortSignal) {
    return save(metadata, files, signal)
  }
}

export const xbpHelpers = new XbpHelpers()

export async function load(xbpFile: File) {
  const files: LazyFiles = {}
  const unzipped = await unzip(new Uint8Array(await xbpFile.arrayBuffer()))
  for (const [path, bytes] of Object.entries(unzipped)) {
    files[path] = new LazyFile(filename(path), async () => bytes.buffer)
  }
  return readPortableProject(files, ProjectType.Game)
}

export async function save(metadata: PartialMetadata, files: LazyFiles, signal?: AbortSignal) {
  const zippable: Zippable = {}
  await Promise.all(
    Object.entries(
      writePortableProject({ metadata: projectMetadata(metadata.type ?? ProjectType.Game, metadata), files })
    ).map(async ([path, file]) => {
      if (file != null) zippable[path] = new Uint8Array(await file.arrayBuffer(signal))
    })
  )
  const zipped = await zip(zippable, { level: 6, signal })
  return new File([zipped], (metadata.displayName || 'Untitled') + '.xbp')
}
