import { useModal, useConfirmDialog } from '@/components/ui'
import ModificationWarningModal from '@/components/common/ModificationWarningModal.vue'
import { Visibility, deleteProject } from '@/apis/project'
import { capture } from '@/utils/exception'
import { useI18n } from '@/utils/i18n'
import type { GameProject } from '@/models/game/project'
import type { ProjectSerialized } from '@/models/project'
import type { Editing } from '@/components/editor/common/editing'
import type { GenState } from '@/components/editor/game/gen'
import ProjectCreateModal from './ProjectCreateModal.vue'
import ProjectOpenModal from './ProjectOpenModal.vue'
import ProjectSharingLinkModal from '../ProjectSharingLinkModal.vue'
import ProjectPublishModal from './ProjectPublishModal.vue'
import ProjectPublishedModal from './ProjectPublishedModal.vue'
import ProjectModifyNameModal from './ProjectModifyNameModal.vue'
import { updateProjectMetadata, writeProject } from '../write'

/**
 * Default-project assets live in `./default-project` and are assembled by `createDefaultProject`.
 * Update that directory from an exported project, excluding generated project metadata and config.
 */
export function useCreateProject() {
  const modal = useModal(ProjectCreateModal)

  return function createProject(remixSource?: string) {
    return modal({ remixSource })
  }
}

/** Saves an existing project snapshot as a new owned project. */
export function useSaveProjectAs() {
  const modal = useModal(ProjectCreateModal)

  return function saveProjectAs(project: ProjectSerialized, projectNameTip?: string) {
    return modal({ sourceProject: project, projectNameTip })
  }
}

export function useOpenProject() {
  const modal = useModal(ProjectOpenModal)

  return function openProject() {
    return modal({})
  }
}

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

export function useModifyProjectName() {
  const warningModal = useModal(ModificationWarningModal)
  const modifyNameModal = useModal(ProjectModifyNameModal)

  return async function modifyProjectName(project: GameProject, editing?: Editing) {
    await warningModal({
      radar: { name: 'project-name-warning-modal', desc: 'Warning modal shown before editing project name' },
      title: { en: 'Modify project name', zh: '修改项目名' },
      tip: { en: 'Changing the project name may have the following impacts.', zh: '修改项目名，可能造成以下影响。' },
      items: [
        {
          en: 'The project page and editor URLs will change to use the new project name.',
          zh: '修改项目名后，项目主页和编辑页的网址也会改变。'
        },
        {
          en: 'Existing links should currently redirect to the new address, but may stop pointing to this project if the old project name is claimed again in the future.',
          zh: '现有链接当前通常会自动跳转到新地址，但如果旧项目名将来被重新占用，这些链接可能不再指向当前项目。'
        },
        {
          en: 'This operation may take a moment to complete.',
          zh: '该操作可能需要一点时间才能完成。'
        }
      ],
      confirmText: { en: 'I understand, let me change the project name', zh: '我已知晓，让我更改项目名' },
      confirmRadar: { name: 'continue-button', desc: 'Click to continue editing project name' }
    })
    return modifyNameModal({ project, editing })
  }
}

export function usePublishProject() {
  const { t } = useI18n()
  const withConfirm = useConfirmDialog()
  const invokePublishModal = useModal(ProjectPublishModal)
  const invokePublishedModal = useModal(ProjectPublishedModal)

  return async function publishProject(
    /** The project's editable content and its corresponding revision. */
    project: GameProject,
    editing?: Editing,
    genState?: Pick<GenState, 'hasDrafts'>
  ) {
    if (genState?.hasDrafts) {
      await withConfirm({
        title: t({
          en: 'Continue publishing with unfinished asset drafts?',
          zh: '存在未完成的素材草稿，要继续发布吗？'
        }),
        content: t({
          en: 'Unfinished asset drafts will be included in the published project. You can continue publishing or finish them first.',
          zh: '未完成的素材草稿将随项目一同发布。你可以继续发布，或先完成这些草稿。'
        }),
        cancelText: t({ en: 'Cancel', zh: '取消' }),
        confirmText: t({ en: 'Continue', zh: '继续发布' })
      })
    }
    await invokePublishModal({ project, editing })
    invokePublishedModal({ project }).catch(capture)
  }
}

export function useUnpublishProject() {
  const { t } = useI18n()
  const withConfirm = useConfirmDialog()
  // TODO: message for exception
  async function makePrivate(project: GameProject, editing?: Editing) {
    await editing?.flushSaving()
    await writeProject(project, editing, async (applyWriteMetadata) => {
      applyWriteMetadata(await updateProjectMetadata(project, { visibility: Visibility.Private }))
    })
  }

  return async function unpublishProject(project: GameProject, editing?: Editing) {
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
