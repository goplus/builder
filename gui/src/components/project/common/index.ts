import { nextTick } from 'vue'
import { useI18n } from '@/utils/i18n'
import { deleteProject, Visibility } from '@/apis/project'
import type { IProject } from '@/models/project'
import { useModal, useConfirmDialog } from '@/components/ui'
import type { Editing } from '@/components/editor/common/editing'
import ProjectSharingLinkModal from './ProjectSharingLinkModal.vue'
import { updateProjectMetadata, writeProject } from './write'

export function useRemoveProject() {
  const { t } = useI18n()
  const withConfirm = useConfirmDialog()

  return async function removeProject(owner: string, name: string, displayName: string) {
    const projectFullName = `${owner}/${name}`
    return withConfirm({
      title: t({
        en: `Delete project ${displayName} (${projectFullName})`,
        zh: `删除项目 ${displayName} (${projectFullName})`
      }),
      content: t({
        en: `Deleted projects cannot be recovered. Are you sure you want to delete project ${displayName} (${projectFullName})?`,
        zh: `删除后的项目无法恢复，确定要删除项目 ${displayName} (${projectFullName}) 吗？`
      }),
      // TODO: message for exception
      confirmHandler: () => deleteProject(owner, name)
    })
  }
}

export function useShareProject() {
  const modal = useModal(ProjectSharingLinkModal)

  return async function shareProject(owner: string, name: string) {
    await modal({ owner, name })
  }
}

export function useUnpublishProject() {
  const { t } = useI18n()
  const withConfirm = useConfirmDialog()

  async function makePrivate(project: IProject, editing?: Editing) {
    if (editing != null) {
      // Let autosave observe edits made in the current tick before flushing.
      await nextTick()
      await editing.flushSaving()
    }
    await writeProject(project, editing, async (applyWriteMetadata) => {
      applyWriteMetadata(await updateProjectMetadata(project, { visibility: Visibility.Private }))
    })
  }

  return async function unpublishProject(project: IProject, editing?: Editing) {
    return withConfirm({
      title: t({ en: 'Unpublish project', zh: '取消发布项目' }),
      content: t({
        en: 'Unpublishing will make this project private. Others won’t be able to access it through a share link.',
        zh: '取消发布后，项目将转为私有，其他人无法再通过分享链接访问。'
      }),
      confirmText: t({ en: 'Unpublish', zh: '取消发布' }),
      cancelText: t({ en: 'Keep public', zh: '保持公开' }),
      confirmHandler: () => makePrivate(project, editing)
    })
  }
}
