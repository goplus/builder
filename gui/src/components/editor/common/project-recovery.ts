import { useRouter } from 'vue-router'
import { useI18n } from '@/utils/i18n'
import { getProjectEditorRoute } from '@/apps/xbuilder/router'
import { type ProjectSerialized } from '@/models/project'
import { localHelpers } from '@/models/common/local'
import { useConfirmDialogWithResult } from '@/components/ui'
import type { ILocalCache } from './editing'

export class LocalProjectCache implements ILocalCache {
  constructor(private key: string) {}

  load(signal?: AbortSignal) {
    return localHelpers.load(this.key, signal)
  }

  save(serialized: ProjectSerialized, signal?: AbortSignal) {
    return localHelpers.save(this.key, serialized, signal)
  }

  clear() {
    return localHelpers.clear(this.key)
  }
}

export function useProjectRecovery() {
  const { t } = useI18n()
  const confirm = useConfirmDialogWithResult()
  const router = useRouter()

  const confirmOpenTargetWithAnotherInCache = (targetName: string, cachedName: string): Promise<boolean> => {
    return confirm({
      title: t({
        en: `Open project ${targetName}?`,
        zh: `打开项目 ${targetName}？`
      }),
      content: t({
        en: `There are unsaved changes for project ${cachedName}. The changes will be discarded if you continue to open project ${targetName}. Are you sure to continue?`,
        zh: `项目 ${cachedName} 存在未保存的变更，若继续打开项目 ${targetName}，项目 ${cachedName} 的变更将被丢弃。确定继续吗？`
      }),
      cancelText: t({
        en: `Open project ${cachedName}`,
        zh: `打开项目 ${cachedName}`
      })
    })
  }

  function confirmDiscardStaleCache() {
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
    confirmOpenTargetWithAnotherInCache,
    confirmDiscardStaleCache,
    openProject(owner: string, name: string) {
      void router.push(getProjectEditorRoute(owner, name))
    }
  }
}
