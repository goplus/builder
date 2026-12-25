<template>
  <UIMenuItem @click="handleExportProjectFile">
    <template #icon><img :src="exportProjectSvg" /></template>
    <slot>{{ $t({ en: 'Export project file', zh: '导出项目文件' }) }}</slot>
  </UIMenuItem>
</template>

<script setup lang="ts">
import saveAs from 'file-saver'
import { useMessageHandle } from '@/utils/exception'
import { useI18n } from '@/utils/i18n'
import { xbpHelpers } from '@/models/common/xbp'
import type { IEditorState } from '../EditorStateProvider.vue'
import { UIMenuItem, useMessage } from '@/components/ui'
import exportProjectSvg from '../../game/navbar/icons/export-project.svg'

const props = defineProps<{ editor: IEditorState }>()
const i18n = useI18n()
const m = useMessage()

const handleExportProjectFile = useMessageHandle(
  async () => {
    const { editor } = props
    const xbpFile = await m.withLoading(
      editor.export().then((serialized) => xbpHelpers.save(serialized, editor.editing.getSignal())),
      i18n.t({ en: 'Exporting project file', zh: '导出项目文件中' })
    )
    saveAs(xbpFile, xbpFile.name) // TODO: what if user cancelled download?
  },
  { en: 'Failed to export project file', zh: '导出项目文件失败' }
).fn
</script>
