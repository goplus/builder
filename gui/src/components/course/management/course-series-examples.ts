import { fromConfig } from '@/models/common/file'
import { readGuidedCourseConfig } from '@/models/guided-course/project'
import type { ProjectSerialized } from '@/models/project'

type ExampleProject = { owner: string; name: string }

// Match only the project identity, so the path within the editor, query and hash survive a move.
const editorProjectPrefix = /^\/editor\/([^/?#]+)\/([^/?#]+)/

export function getGuidedExample(entrypoint: string): ExampleProject | null {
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
  resolve: (owner: string, name: string) => ExampleProject | undefined,
  signal?: AbortSignal
): Promise<ProjectSerialized> {
  const config = await readGuidedCourseConfig(project.files, signal)
  const source = getGuidedExample(config.entrypoint)
  if (source == null) return project
  const target = resolve(source.owner, source.name)
  if (target == null) return project
  const prefix = `/editor/${encodeURIComponent(target.owner)}/${encodeURIComponent(target.name)}`
  const entrypoint = config.entrypoint.replace(editorProjectPrefix, () => prefix)
  if (entrypoint === config.entrypoint) return project
  return { ...project, files: { ...project.files, 'index.json': fromConfig('index.json', { ...config, entrypoint }) } }
}
