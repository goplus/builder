<script setup lang="ts">
import saveAs from 'file-saver'
import { onMounted, onUnmounted, shallowRef } from 'vue'
import { Cancelled, capture, Exception } from '@/utils/exception'
import type { LocaleMessage } from '@/utils/i18n'
import { humanizeFileSize } from '@/utils/utils'
import type { CourseSeriesDetail } from '@/apis/course-series'
import { UIButton, UIFormModal } from '@/components/ui'
import { exportCourseSeriesFile } from './course-series-file'

const props = defineProps<{ visible: boolean; series: CourseSeriesDetail }>()
const emit = defineEmits<{ cancelled: []; resolved: [] }>()
const file = shallowRef<File | null>(null)
const progress = shallowRef<{ completed: number; total: number } | null>(null)
const failure = shallowRef<LocaleMessage | null>(null)
const ctrl = new AbortController()
onUnmounted(() => ctrl.abort(new Cancelled('export dialog closed')))

onMounted(async () => {
  try {
    const archive = await exportCourseSeriesFile(props.series, ctrl.signal, (completed, total) => {
      progress.value = { completed, total }
    })
    ctrl.signal.throwIfAborted()
    saveAs(archive, archive.name)
    file.value = archive
  } catch (e) {
    if (ctrl.signal.aborted) return
    capture(e, 'failed to export course series file')
    failure.value = (e instanceof Exception && e.userMessage) || {
      en: 'Failed to export the series.',
      zh: '导出课程系列失败。'
    }
  }
})

function close() {
  ctrl.abort(new Cancelled('export dialog closed'))
  if (file.value != null) emit('resolved')
  else emit('cancelled')
}
</script>

<template>
  <UIFormModal
    :radar="{ name: 'course-series-export-modal', desc: 'Export a course series file' }"
    :visible="visible"
    :title="$t({ en: `Export “${series.title}”`, zh: `导出“${series.title}”` })"
    :mask-closable="false"
    @update:visible="close"
  >
    <p v-if="failure != null" role="alert" class="text-danger-main">{{ $t(failure) }}</p>
    <p v-else-if="file != null" role="status">
      {{
        $t({
          en: `Saved "${file.name}" (${humanizeFileSize(file.size).en}).`,
          zh: `已保存“${file.name}”（${humanizeFileSize(file.size).zh}）。`
        })
      }}
    </p>
    <p v-else role="status">
      {{
        progress != null && progress.total > 0
          ? $t({
              en: `Preparing project files… (${progress.completed}/${progress.total})`,
              zh: `正在准备项目文件…（${progress.completed}/${progress.total}）`
            })
          : $t({ en: 'Preparing the series file…', zh: '正在准备课程系列文件…' })
      }}
    </p>
    <div class="mt-6 flex justify-end">
      <UIButton v-radar="{ name: 'close-button', desc: 'Close the export dialog' }" @click="close">
        {{ failure != null || file != null ? $t({ en: 'Close', zh: '关闭' }) : $t({ en: 'Cancel', zh: '取消' }) }}
      </UIButton>
    </div>
  </UIFormModal>
</template>
