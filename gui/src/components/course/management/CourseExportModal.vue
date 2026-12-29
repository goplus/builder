<script lang="ts" setup>
/** Export a course to a file, showing each step as it goes, and save the file once it is ready. */
import saveAs from 'file-saver'
import { computed, onMounted, onUnmounted, ref, shallowRef } from 'vue'
import type { LocaleMessage } from '@/utils/i18n'
import { Cancelled, capture, Exception } from '@/utils/exception'
import { humanizeFileSize } from '@/utils/utils'
import type { Course } from '@/apis/course'
import { useCloudStorage } from '@/stores/cloud'
import { UIButton, UIModalDialog } from '@/components/ui'
import CourseFileSteps, { type StepStatus } from './CourseFileSteps.vue'
import { exportCourseFile, type CourseFileProgress, type CourseFileStep } from './course-file'

const props = defineProps<{
  visible: boolean
  course: Course
}>()

const emit = defineEmits<{
  cancelled: []
  resolved: []
}>()

type Phase = 'exporting' | 'done' | 'failed'
const cloudStorage = useCloudStorage()
const phase = ref<Phase>('exporting')
const progress = shallowRef<CourseFileProgress | null>(null)
const exported = shallowRef<File | null>(null)
const failure = shallowRef<LocaleMessage | null>(null)
const ctrl = new AbortController()

const stepLabels: Array<{ step: CourseFileStep; label: LocaleMessage }> = [
  { step: 'read', label: { en: 'Read the course', zh: '读取课程' } },
  { step: 'download', label: { en: 'Prepare the project files', zh: '准备项目文件' } },
  { step: 'pack', label: { en: 'Pack the file', zh: '打包文件' } }
]

const steps = computed(() => {
  const currentIndex = stepLabels.findIndex(({ step }) => step === (progress.value?.step ?? 'read'))
  return stepLabels.map(({ step, label }, index) => {
    let status: StepStatus
    if (phase.value === 'done' || index < currentIndex) status = 'done'
    else if (index > currentIndex) status = 'pending'
    else status = phase.value === 'failed' ? 'failed' : 'running'
    return { step, label, status }
  })
})

onMounted(async () => {
  try {
    const file = await exportCourseFile(cloudStorage, props.course, {
      signal: ctrl.signal,
      onProgress: (p) => (progress.value = p)
    })
    exported.value = file
    phase.value = 'done'
    saveAs(file, file.name)
  } catch (e) {
    if (e instanceof Cancelled) return // Cancelled by the author, who closed the dialog
    if (e instanceof Exception && e.userMessage != null) {
      failure.value = e.userMessage
    } else {
      capture(e, 'failed to export course file')
      failure.value = { en: 'Failed to export the course file', zh: '导出课程文件失败' }
    }
    phase.value = 'failed'
  }
})

onUnmounted(() => ctrl.abort(new Cancelled('export dialog closed')))

function handleCancel() {
  ctrl.abort(new Cancelled('export cancelled'))
  emit('cancelled')
}

function handleClose() {
  if (phase.value === 'exporting') return
  if (phase.value === 'done') emit('resolved')
  else emit('cancelled')
}

const summary = computed<LocaleMessage | null>(() => {
  const file = exported.value
  if (file == null) return null
  const size = humanizeFileSize(file.size)
  return {
    en: `Saved "${file.name}" (${size.en}).`,
    zh: `已保存“${file.name}”（${size.zh}）。`
  }
})
</script>

<template>
  <UIModalDialog
    :radar="{ name: 'course-export-modal', desc: 'Dialog showing the export of a course file' }"
    :visible="visible"
    :mask-closable="false"
    @update:visible="handleClose"
  >
    <div class="flex flex-col">
      <header class="flex h-14 items-center px-6">
        <h2 class="m-0 flex-1 truncate text-xl font-normal text-title">
          {{ $t({ en: `Export "${course.title}"`, zh: `导出“${course.title}”` }) }}
        </h2>
      </header>
      <div class="flex flex-col gap-5 border-t border-dividing-line-2 px-6 py-5">
        <CourseFileSteps :steps="steps" :progress="progress" />
        <p v-if="phase === 'done' && summary != null" class="m-0 rounded-md bg-green-100 p-4 text-grey-900">
          {{ $t(summary) }}
        </p>
        <p v-if="phase === 'failed' && failure != null" class="m-0 rounded-md bg-danger-100 p-4 text-danger-main">
          {{ $t(failure) }}
        </p>
      </div>
      <footer class="flex justify-end gap-3 border-t border-dividing-line-2 px-6 py-4">
        <UIButton
          v-if="phase === 'exporting'"
          v-radar="{ name: 'cancel-button', desc: 'Click to cancel the export' }"
          type="neutral"
          @click="handleCancel"
        >
          {{ $t({ en: 'Cancel', zh: '取消' }) }}
        </UIButton>
        <UIButton
          v-else
          v-radar="{ name: 'close-button', desc: 'Click to close the dialog' }"
          type="primary"
          @click="handleClose"
        >
          {{ phase === 'done' ? $t({ en: 'Done', zh: '完成' }) : $t({ en: 'Close', zh: '关闭' }) }}
        </UIButton>
      </footer>
    </div>
  </UIModalDialog>
</template>
