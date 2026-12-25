import { toValue, watchEffect, type WatchSource, watch, shallowRef } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from '@/utils/i18n'
import { useNetwork } from '@/utils/network'
import { Disposable, getCleanupSignal } from '@/utils/disposable'
import type { ProgressReporter } from '@/utils/progress'
import { Cancelled, capture } from '@/utils/exception'
import Mutex from '@/utils/mutex'
import type { IProject, ProjectSerialized } from '@/models/project'
import type { CloudProject, RecoveryOptions } from '@/models/common/cloud/storage'
import { useSignedIn, type SignedIn } from '@/stores/user'
import { useConfirmDialogWithResult } from '@/components/ui'
import { getProjectEditorRoute } from '@/apps/xbuilder/router'

export enum EditingMode {
  /**
   * Updates will be saved automatically.
   * The default mode.
   */
  AutoSave,
  /**
   * Updates stay in this editor.
   * Typically when editing a project that is not owned by the user.
   */
  EffectFree
}

export type LoadProjectContext = { reporter: ProgressReporter; signal: AbortSignal }

/** One editor session, shared with its embedded editors. */
export interface Editing {
  readonly project: IProject
  /** Serializes edits and consistent reads. Never reacquire this inside a history action. */
  readonly mutex: Mutex
  readonly mode: EditingMode
  readonly dirty: boolean
  readonly saving: boolean
  readonly savingError: unknown
  loadProject(ctx: LoadProjectContext): Promise<void>
  startEditing(): void
  flushSaving(): Promise<void>
  resetDirty(): void
  getSignal(): AbortSignal
  dispose(): void
}

export class CloudEditing extends Disposable implements Editing {
  get conflict() {
    return this.cloudProject?.conflict ?? null
  }

  constructor(
    readonly project: IProject,
    private isOnline: WatchSource<boolean>,
    private signedIn: Pick<SignedIn, 'username'> | null,
    private uiHelpers: RecoveryOptions,
    readonly cloudProject: CloudProject | null = null
  ) {
    super()
  }

  get online() {
    return toValue(this.isOnline)
  }

  readonly mutex = new Mutex()

  get mode() {
    const username = this.signedIn?.username
    if (username == null || username !== this.cloudProject?.projectData.owner) return EditingMode.EffectFree
    return EditingMode.AutoSave
  }

  private startAutoPreload() {
    this.addDisposer(
      watchEffect((onCleanup) => {
        const signal = getCleanupSignal(onCleanup)
        const files = this.project.exportFiles()
        Object.values(files).forEach((file) => {
          if (file == null) return
          file.arrayBuffer(signal).catch((e) => {
            capture(e, 'Failed to preload file ' + file.name)
          })
        })
      })
    )
  }

  // A local draft is already dirty on open, before a clean snapshot exists.
  private saved = shallowRef<ProjectSerialized | 'unsaved' | null>(null)
  private started = false

  get dirty() {
    return this.saved.value != null && this.saved.value !== this.project.export()
  }

  resetDirty() {
    this.saved.value = this.project.export()
  }

  get saving() {
    return this.cloudProject?.isSaving(this.project.export()) ?? false
  }

  get savingError() {
    return this.cloudProject?.getSavingError(this.project.export()) ?? null
  }

  // Always sample the draft under the session lock, including for offline saves.
  private updateSaving() {
    if (this.isDisposed || !this.cloudProject) return
    if (this.mode !== EditingMode.AutoSave) return
    if (this.dirty) this.cloudProject.scheduleSave(this.project.export())
  }

  /** Wait for edits already queued, including changes the Vue watcher hasn't observed yet. */
  async flushSaving() {
    while (true) {
      const cloudProject = await this.mutex.runExclusive(() => {
        this.getSignal().throwIfAborted()
        if (!this.started || this.mode !== EditingMode.AutoSave) throw new Cancelled('Saving is unavailable')
        if (this.conflict) throw this.conflict
        if (!this.dirty) return null
        this.updateSaving()
        return this.cloudProject
      })
      if (!cloudProject) return
      await cloudProject.flushSaving()
    }
  }

  async loadProject({ reporter, signal }: LoadProjectContext) {
    const { cloudProject } = this
    if (cloudProject == null) return
    reporter.startAutoReport(1000, { signal })
    const { project: data, dirty } = await cloudProject.loadForEditing(
      this.uiHelpers,
      this.mode === EditingMode.EffectFree,
      signal
    )
    signal.throwIfAborted()
    await this.project.load(data, signal)
    signal.throwIfAborted()
    reporter.report(1)
    if (dirty) this.saved.value = 'unsaved'
  }

  startEditing() {
    if (this.started) throw new Error('Editing already started')
    this.started = true
    if (this.saved.value == null) this.resetDirty()
    this.startAutoPreload()
    this.cloudProject?.startSaving({
      signal: this.getSignal(),
      isOnline: this.isOnline,
      onSaved: (snapshot) => {
        this.saved.value = snapshot
      }
    })
    this.addDisposer(
      watch(
        [() => this.project.export(), () => this.mode],
        ([, mode]) => {
          if (mode !== EditingMode.AutoSave) return this.cloudProject?.cancelSaving()
          void this.mutex.runExclusive(() => this.updateSaving()).catch((e) => capture(e, 'Failed to schedule save'))
        },
        { immediate: true }
      )
    )
  }
}

/** A preloaded project without cloud data is edited without writing to a local backup or the cloud. */
export function useCreateEditing() {
  const signedIn = useSignedIn()
  const { isOnline } = useNetwork()
  const uiHelpers = useUIHelpersForLoadingProject()

  return (project: IProject, cloudProject: CloudProject | null = null) =>
    new CloudEditing(project, isOnline, cloudProject == null ? null : signedIn, uiHelpers, cloudProject)
}

function useUIHelpersForLoadingProject() {
  const { t } = useI18n()
  const confirm = useConfirmDialogWithResult()
  const router = useRouter()

  function confirmDiscardOtherBackup(targetName: string, backupName: string) {
    return confirm({
      title: t({
        en: `Open project ${targetName}?`,
        zh: `打开项目 ${targetName}？`
      }),
      content: t({
        en: `There are unsaved changes for project ${backupName}. The changes will be discarded if you continue to open project ${targetName}. Are you sure to continue?`,
        zh: `项目 ${backupName} 存在未保存的变更，若继续打开项目 ${targetName}，项目 ${backupName} 的变更将被丢弃。确定继续吗？`
      }),
      cancelText: t({
        en: `Open project ${backupName}`,
        zh: `打开项目 ${backupName}`
      })
    })
  }

  function confirmDiscardStaleBackup() {
    return confirm({
      title: t({ en: 'Open the cloud version?', zh: '打开云端版本？' }),
      content: t({
        en: 'The local draft differs from the cloud version and cannot be saved to the cloud or published. Opening the cloud version discards the draft.',
        zh: '本地草稿与云端版本不一致，无法保存到云端或发布。打开云端版本会丢弃本地草稿。'
      }),
      cancelText: t({ en: 'Open local draft', zh: '打开本地草稿' }),
      confirmText: t({ en: 'Open cloud version', zh: '打开云端版本' })
    })
  }

  return {
    confirmDiscardOtherBackup,
    confirmDiscardStaleBackup,
    openProject(owner: string, name: string) {
      void router.push(getProjectEditorRoute(owner, name))
    }
  }
}
