import { updateProject, type UpdateProjectParams } from '@/apis/project'
import type { File } from '@/models/common/file'
import { createFileWithUniversalUrl } from '@/models/common/cloud'
import type { IProject, PartialMetadata } from '@/models/project'
import type { Editing } from '@/components/editor/common/editing'

type ApplyWriteMetadata = (metadata: PartialMetadata & { revision: number }) => void

export function writeProject<T>(
  project: Pick<IProject, 'setMetadata'>,
  editing: Pick<Editing, 'applyWriteMetadata' | 'writeToCloud'> | undefined,
  write: (applyWriteMetadata: ApplyWriteMetadata) => Promise<T>
) {
  if (editing == null) return write((metadata) => project.setMetadata(metadata))
  return editing.writeToCloud(() => write((metadata) => editing.applyWriteMetadata(metadata)))
}

export async function updateProjectMetadata(
  project: Pick<IProject, 'owner' | 'name' | 'revision'> & { thumbnail?: File | null },
  updates: Pick<
    UpdateProjectParams,
    'name' | 'displayName' | 'visibility' | 'description' | 'instructions' | 'thumbnail'
  >
) {
  const { owner, name, revision } = project
  if (owner == null || name == null || revision == null) throw new Error('Project state is not loaded')
  const saved = await updateProject(owner, name, { ...updates, expectedRevision: revision })
  return {
    owner: saved.owner,
    name: saved.name,
    revision: saved.revision,
    updatedAt: saved.updatedAt,
    ...(saved.releaseCount != null && { releaseCount: saved.releaseCount }),
    ...(updates.displayName != null && { displayName: saved.displayName }),
    ...(updates.visibility != null && { visibility: saved.visibility }),
    ...(updates.description != null && { description: saved.description }),
    ...(updates.instructions != null && { instructions: saved.instructions }),
    ...(updates.thumbnail != null && {
      thumbnail:
        saved.thumbnail === ''
          ? null
          : project.thumbnail?.meta.universalUrl === saved.thumbnail
            ? project.thumbnail
            : createFileWithUniversalUrl(saved.thumbnail)
    })
  }
}
