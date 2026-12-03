import { useModal, useConfirmDialog } from '@/components/ui'
import { deleteProject } from '@/apis/project'
import { useI18n } from '@/utils/i18n'
import ProjectSharingLinkModal from './ProjectSharingLinkModal.vue'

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
