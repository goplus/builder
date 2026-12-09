import { nextTick, onMounted, onUnmounted, toValue, type WatchSource } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import { Exception } from '@/utils/exception'
import { useI18n, type LocaleMessage } from '@/utils/i18n'
import { useConfirmDialogWithResult, useMessage } from '@/components/ui'
import { EditingMode, type Editing } from './editing'

export function useEditorPageNavigationGuard(editingSource: WatchSource<Editing | null>) {
  const { t } = useI18n()
  const confirm = useConfirmDialogWithResult()
  const message = useMessage()

  function confirmLeaveEditor(content: LocaleMessage): Promise<boolean> {
    return confirm({
      title: t({
        en: 'Leave editor',
        zh: '离开编辑器'
      }),
      content: t(content),
      cancelText: t({
        en: 'Keep editing',
        zh: '继续编辑'
      }),
      confirmText: t({
        en: 'Leave',
        zh: '离开'
      })
    })
  }

  async function beforeLeaving() {
    // Let pending file changes update the dirty flag before deciding whether to block navigation.
    await nextTick()
    const editing = toValue(editingSource)
    if (editing == null || !editing.dirty) return true
    if (editing.mode === EditingMode.EffectFree) {
      return confirmLeaveEditor({
        en: 'Project edits will not be saved if you leave now. Are you sure to leave?',
        zh: '若现在离开，对项目的修改将不会被保存。确定要离开吗？'
      })
    }
    if (editing.saving == null) return true
    try {
      await message.withLoading(editing.flushSaving(), t({ en: 'Saving project...', zh: '保存项目中...' }))
      return true
    } catch (error) {
      const reason = error instanceof Exception ? error.userMessage : null
      return confirmLeaveEditor({
        en: `Project edits failed to save${reason == null ? '' : ': ' + reason.en}. Your latest changes have not been uploaded and may be lost if browser data is cleared. Are you sure to leave?`,
        zh: `项目修改保存失败${reason == null ? '' : '：' + reason.zh}。最新修改尚未上传，清除浏览器数据后可能丢失。确定要离开吗？`
      })
    }
  }

  onBeforeRouteLeave(beforeLeaving)
  onBeforeRouteUpdate((to, from) => {
    if (
      to.params.ownerNameInput === from.params.ownerNameInput &&
      to.params.projectNameInput === from.params.projectNameInput
    ) {
      return true
    }
    return beforeLeaving()
  })

  function beforeUnload(event: BeforeUnloadEvent) {
    if (toValue(editingSource)?.dirty) event.preventDefault()
  }

  onMounted(() => window.addEventListener('beforeunload', beforeUnload))
  onUnmounted(() => window.removeEventListener('beforeunload', beforeUnload))
}
