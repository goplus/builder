import { fromConfig } from '@/models/common/file'
import { readGuidedCourseConfig } from '@/models/guided-course/project'
import type { ProjectSerialized } from '@/models/project'

export type ProjectAddress = { owner: string; name: string }

export function exampleKey({ owner, name }: ProjectAddress) {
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
  const config = await readGuidedCourseConfig(project.files, signal)
  const source = getGuidedExample(config.entrypoint)
  if (source == null) return project
  // The archive reader requires a sample for every referenced editor project.
  const target = copies.get(exampleKey(source))!
  const prefix = `/editor/${encodeURIComponent(target.owner)}/${encodeURIComponent(target.name)}`
  const entrypoint = config.entrypoint.replace(editorProjectPrefix, () => prefix)
  if (entrypoint === config.entrypoint) return project
  return { ...project, files: { ...project.files, 'index.json': fromConfig('index.json', { ...config, entrypoint }) } }
}
