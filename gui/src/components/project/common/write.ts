import { ActionException } from '@/utils/exception'
import { ApiException, ApiExceptionCode } from '@/apis/common/exception'
import { ProjectType, updateProject, Visibility, type UpdateProjectParams } from '@/apis/project'
import { createProjectRelease } from '@/apis/project-release'
import { generateReleaseName } from '@/models/project'
import type { CloudProjectRecord } from '@/models/common/cloud'
import type { CloudEditorState } from '@/components/editor/common/EditorStateProvider.vue'

type RecordUpdates = Pick<UpdateProjectParams, 'name' | 'visibility'>

/** A details page has a record only. An editor must first flush its draft and serialize writes. */
export async function updateCloudRecord(target: CloudEditorState | CloudProjectRecord, updates: RecordUpdates) {
  if ('editing' in target) {
    await target.flushSaving()
    const { editing } = target
    await editing.writeToCloud(async () =>
      editing.applyWriteMetadata(await patchRecord(editing.requireRecord(), updates))
    )
  } else {
    Object.assign(target, await patchRecord(target, updates))
  }
}

async function patchRecord(record: CloudProjectRecord, updates: RecordUpdates) {
  const { owner, name, revision } = record
  if (owner == null || name == null || revision == null) throw new Error('Project state is not loaded')
  const saved = await updateProject(owner, name, { ...updates, expectedRevision: revision })
  return {
    owner: saved.owner,
    name: saved.name,
    revision: saved.revision,
    updatedAt: saved.updatedAt,
    releaseCount: saved.releaseCount,
    ...(updates.visibility != null && { visibility: saved.visibility })
  }
}

/** Flush the editable draft before starting the serialized visibility and release writes. */
export async function publishProjectDraft(editor: CloudEditorState, description: string) {
  const { editing, project } = editor
  const signal = editing.getSignal()
  await editor.flushSaving()
  await editing.writeToCloud(async () => {
    const record = editing.requireRecord()
    const { owner, name, visibility } = record
    const wasPrivate = visibility === Visibility.Private
    const revision = record.revision
    let publishedRevision = revision
    if (wasPrivate) {
      const updated = await patchRecord(record, { visibility: Visibility.Public })
      editing.applyWriteMetadata(updated)
      publishedRevision = updated.revision
    }
    try {
      const release = await createProjectRelease(
        owner,
        name,
        { name: generateReleaseName(), description, expectedProjectRevision: publishedRevision },
        signal
      )
      signal.throwIfAborted()
      editing.applyWriteMetadata({
        revision: release.projectRevision,
        releaseCount: (record.releaseCount ?? 0) + 1
      })
    } catch (error) {
      if (!wasPrivate || (error instanceof ApiException && error.code === ApiExceptionCode.errorProjectStateMismatch)) {
        throw error
      }
      if (project.type === ProjectType.Game) throw error
      throw new ActionException(error, {
        en: 'the lesson is public, but we couldn’t confirm whether this version was published',
        zh: '这节课已公开，但无法确认本次发布是否成功'
      })
    }
  })
}
