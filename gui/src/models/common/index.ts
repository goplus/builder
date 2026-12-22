import { fromText, toText, type Files } from './file'
import type { ProjectMetadata } from '../project'

export type Size = {
  width: number
  height: number
}

export function assign<T extends object>(instance: T, patches: Partial<T>) {
  Object.assign(instance, patches)
}

export const aiDescriptionFileName = 'builder-ai-description.md'
export const aiDescriptionHashFileName = 'builder-ai-description.hash'

/** Create AI description files from metadata */
export function createAIDescriptionFiles(metadata: ProjectMetadata): Files {
  const files: Files = {}
  if (metadata.aiDescription) {
    files[aiDescriptionFileName] = fromText(aiDescriptionFileName, metadata.aiDescription)
  }
  if (metadata.aiDescriptionHash) {
    files[aiDescriptionHashFileName] = fromText(aiDescriptionHashFileName, metadata.aiDescriptionHash)
  }
  return files
}

/** Extract AI description from files and remove them from files */
export async function extractAIDescription(files: Files) {
  let aiDescription = ''
  const aiDescriptionFile = files[aiDescriptionFileName]
  if (aiDescriptionFile != null) {
    aiDescription = await toText(aiDescriptionFile)
    delete files[aiDescriptionFileName]
  }

  let aiDescriptionHash = ''
  const aiDescriptionHashFile = files[aiDescriptionHashFileName]
  if (aiDescriptionHashFile != null) {
    aiDescriptionHash = await toText(aiDescriptionHashFile)
    delete files[aiDescriptionHashFileName]
  }

  return { aiDescription, aiDescriptionHash }
}
