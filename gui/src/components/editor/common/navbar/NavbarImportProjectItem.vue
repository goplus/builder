<script lang="ts">
import { DefaultException } from '@/utils/exception'
import { xbpHelpers } from '@/models/common/xbp'
import type { IProject } from '@/models/project'
import type { Editing } from '../editing'
import type { History } from '../history'

const importProjectFileMessage = { en: 'Import project file', zh: '导入项目文件' }

/** Replace the editable content and portable metadata. */
export async function replaceProjectFromXbp(project: IProject, editing: Editing, file: File, history: History) {
  const signal = editing.getSignal()
  const serialized = await xbpHelpers.load(file)
  signal.throwIfAborted()
  if (serialized.metadata.type !== project.type) {
    throw new DefaultException({
      en: 'Choose a file of the same project type.',
      zh: '请选择相同项目类型的文件。'
    })
  }

  // TODO: An in-flight autosave can apply older metadata while an import is replacing the draft.
  // TODO: Persist metadata-only imports when unchanged files leave no autosave scheduled.
  // https://github.com/goplus/builder/issues/3896
  await history.doAction({ name: importProjectFileMessage }, async () => {
    signal.throwIfAborted()
    await project.load(serialized, signal)
    signal.throwIfAborted()
  })
}
</script>

<script setup lang="ts">
import { useMessageHandle } from '@/utils/exception'
import { selectFile } from '@/utils/file'
import { useI18n } from '@/utils/i18n'
import { UIMenuItem, useConfirmDialog, useMessage } from '@/components/ui'
import { useEditorState } from '../EditorStateProvider.vue'
import importProjectIcon from './icons/import-project.svg'

const { project, editing, history } = useEditorState()
const { t } = useI18n()
const confirm = useConfirmDialog()
const message = useMessage()

const importProject = useMessageHandle(
  async () => {
    const file = await selectFile({ accept: ['xbp', 'gbp'] })
    await confirm({
      title: t({ en: 'Replace project draft?', zh: '替换项目草稿？' }),
      content: t({
        en: `"${file.name}" will replace this project’s content, title, cover and settings.`,
        zh: `“${file.name}”将替换此项目的内容、标题、封面和设置。`
      }),
      confirmText: t({ en: 'Replace draft', zh: '替换草稿' }),
      cancelText: t({ en: 'Cancel', zh: '取消' })
    })
    await message.withLoading(
      replaceProjectFromXbp(project, editing, file, history),
      t({ en: 'Importing project file', zh: '正在导入项目文件' })
    )
  },
  { en: 'Failed to import project file', zh: '导入项目文件失败' },
  { en: 'Project imported', zh: '项目已导入' }
)
</script>

<template>
  <UIMenuItem
    v-radar="{ name: 'import-project-button', desc: 'Replace the draft with a project file' }"
    :disabled="importProject.isLoading.value"
    @click="importProject.fn"
  >
    <template #icon><img :src="importProjectIcon" alt="" /></template>
    {{ $t({ en: 'Import project file...', zh: '导入项目文件...' }) }}
  </UIMenuItem>
</template>
