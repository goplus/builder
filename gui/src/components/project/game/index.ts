import { capture } from '@/utils/exception'
import { useI18n } from '@/utils/i18n'
import type { GameProject } from '@/models/game/project'
import type { ProjectSerialized } from '@/models/project'
import { useModal, useConfirmDialog } from '@/components/ui'
import ModificationWarningModal from '@/components/common/ModificationWarningModal.vue'
import type { Editing } from '@/components/editor/common/editing'
import ProjectCreateModal from './ProjectCreateModal.vue'
import ProjectOpenModal from './ProjectOpenModal.vue'
import ProjectPublishModal from './ProjectPublishModal.vue'
import ProjectPublishedModal from './ProjectPublishedModal.vue'
import ProjectModifyNameModal from './ProjectModifyNameModal.vue'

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
    editing?: Editing
  ) {
    if (
      project.spriteGens.length > 0 ||
      project.stage.backdropGens.length > 0 ||
      project.stage.backdrops.some((b) => b.edit != null) ||
      project.sprites.some(
        (s) => s.costumeGens.length > 0 || s.animationGens.length > 0 || s.costumes.some((c) => c.edit != null)
      )
    ) {
      await withConfirm({
        title: t({
          en: 'Continue publishing with unfinished generation or editing?',
          zh: '还有素材未完成生成或修改，要继续发布吗？'
        }),
        content: t({
          en: 'These unfinished assets will be included in the published project.',
          zh: '这些未完成的素材也会随项目一起发布。'
        }),
        cancelText: t({ en: 'Cancel', zh: '取消' }),
        confirmText: t({ en: 'Continue', zh: '继续发布' })
      })
    }
    await invokePublishModal({ project, editing })
    invokePublishedModal({ project }).catch(capture)
  }
}
