<script lang="ts" setup>
/**
 * Import a course series file, into a series or as a new one, showing each step as it goes: the file is read and
 * checked, what it would change is confirmed, and then it is imported. It can be cancelled until the series is switched
 * to the imported courses; what was written by then is undone.
 */
import { computed, onMounted, onUnmounted, ref, shallowRef } from 'vue'
import { useI18n, type LocaleMessage } from '@/utils/i18n'
import { Cancelled, capture, DefaultException, Exception } from '@/utils/exception'
import { getCourseSeries, listAllCourseSeriesCourses, type CourseSeries } from '@/apis/course-series'
import { useCourseChangesInSeries, type SeriesWithCourses } from '@/stores/course-series'
import { useSignedIn } from '@/stores/user'
import { UIButton, UICheckbox, UIModal } from '@/components/ui'
import CourseSeriesFileSteps, { type StepStatus } from './CourseSeriesFileSteps.vue'
import {
  importCourseSeriesFile,
  readCourseSeriesFile,
  type CourseSeriesFileProgress,
  type CourseSeriesFileStep,
  type SeriesArchive
} from './course-series-file'
import { courseKindNames } from './kind'

const props = defineProps<{
  visible: boolean
  file: File
  /** The series to import into, replacing its courses, or null to import as a new series. */
  courseSeries: CourseSeries | null
  /** The `order` of a new series. */
  newSeriesOrder: number
}>()

const emit = defineEmits<{
  cancelled: []
  resolved: [result: CourseSeries]
}>()

const i18n = useI18n()
const signedIn = useSignedIn()
const { invalidateCourses } = useCourseChangesInSeries()

type Phase = 'reading' | 'confirming' | 'importing' | 'done' | 'cancelled' | 'failed'
const phase = ref<Phase>('reading')
const progress = shallowRef<CourseSeriesFileProgress>({ step: 'read', done: 0, total: 0, files: null })
const prepared = shallowRef<{
  archive: SeriesArchive
  target: SeriesWithCourses | null
} | null>(null)
const archive = computed(() => prepared.value?.archive ?? null)
const target = computed(() => prepared.value?.target ?? null)
const result = shallowRef<CourseSeries | null>(null)
const message = shallowRef<LocaleMessage | null>(null)
const cancelling = ref(false)
const createReleases = ref(false)
const ctrl = new AbortController()

const running = computed(() => phase.value === 'reading' || phase.value === 'importing')
// Once the series may hold the imported courses, stopping would leave the import part done.
const canCancel = computed(
  () =>
    !cancelling.value &&
    (phase.value === 'reading' || (phase.value === 'importing' && progress.value.step === 'upload'))
)

const stepLabels: Record<CourseSeriesFileStep, LocaleMessage> = {
  read: { en: 'Read the file', zh: '读取文件' },
  check: { en: 'Check the courses', zh: '检查课程' },
  upload: { en: 'Upload and create the projects', zh: '上传并创建项目' },
  commit: { en: 'Update the course series', zh: '更新课程系列' },
  cleanup: { en: 'Delete the old courses', zh: '删除原有课程' },
  undo: { en: 'Undo what was written', zh: '撤销已写入的内容' },
  download: { en: 'Download', zh: '下载' },
  pack: { en: 'Pack', zh: '打包' }
}

/** The step under way when the import failed or was cancelled, before any undoing. */
const interrupted = ref<CourseSeriesFileStep | null>(null)

const steps = computed(() => {
  const keys: CourseSeriesFileStep[] = ['read', 'check']
  if (archive.value != null && phase.value !== 'confirming') {
    keys.push('upload')
    if (progress.value.step === 'undo' || (cancelling.value && phase.value === 'importing')) {
      // A commit found not to have taken is undone too, and stays listed as the step that failed.
      if (interrupted.value === 'commit') keys.push('commit')
      keys.push('undo')
    } else {
      keys.push('commit')
      if (target.value != null && target.value.courses.length > 0) keys.push('cleanup')
    }
  }
  const current = interrupted.value ?? progress.value.step
  const currentIndex = keys.indexOf(current)
  return keys.map((step, index) => ({ step, label: stepLabels[step], status: statusOf(step, index, currentIndex) }))
})

function statusOf(step: CourseSeriesFileStep, index: number, currentIndex: number): StepStatus {
  if (phase.value === 'done' || phase.value === 'confirming') return 'done'
  if (step === 'undo') {
    if (progress.value.step === 'undo' && progress.value.done === 1) return 'done'
    return phase.value === 'failed' ? 'failed' : 'running'
  }
  if (index < currentIndex) return 'done'
  if (index > currentIndex) return 'pending'
  if (cancelling.value) return 'stopped'
  return phase.value === 'failed' || interrupted.value != null ? 'failed' : 'running'
}

function handleProgress(p: CourseSeriesFileProgress) {
  if (p.step === 'undo' && interrupted.value == null) interrupted.value = progress.value.step
  progress.value = p
}

function fail(e: unknown) {
  if (e instanceof Exception && e.userMessage != null) {
    message.value = e.userMessage
  } else {
    capture(e, 'failed to import course series file')
    message.value = { en: 'Failed to import the course series file', zh: '导入课程系列文件失败' }
  }
  phase.value = 'failed'
}

onMounted(async () => {
  try {
    const { signal } = ctrl
    const content = await readCourseSeriesFile(props.file, { signal, onProgress: handleProgress })
    signal.throwIfAborted()
    const courseSeries = props.courseSeries
    if (courseSeries != null) {
      handleProgress({ step: 'check', done: 0, total: 0, files: null })
      const [series, courses] = await Promise.all([
        getCourseSeries(courseSeries.id, signal),
        listAllCourseSeriesCourses(courseSeries.id, signal)
      ])
      signal.throwIfAborted()
      if (series.kind !== content.series.kind) {
        const from = courseKindNames[content.series.kind]
        const to = courseKindNames[series.kind]
        throw new DefaultException({
          en: `A ${from.en} series file cannot replace a ${to.en} series.`,
          zh: `${from.zh}课程系列文件无法替换${to.zh}课程系列。`
        })
      }
      prepared.value = { archive: content, target: { series, courses } }
    } else {
      prepared.value = { archive: content, target: null }
    }
    phase.value = 'confirming'
  } catch (e) {
    if (e instanceof Cancelled) return // Closed by the author
    fail(e)
  }
})

async function handleImport() {
  const data = prepared.value
  if (phase.value !== 'confirming' || data == null) return
  const owner = signedIn.username
  if (owner == null) {
    fail(new DefaultException({ en: 'Please sign in first', zh: '请先登录' }))
    return
  }
  phase.value = 'importing'
  progress.value = { step: 'upload', done: 0, total: 0, files: null }
  try {
    const { series, retainedProjects } = await importCourseSeriesFile(data.archive, {
      owner,
      target: data.target,
      newSeriesOrder: props.newSeriesOrder,
      createReleases: createReleases.value,
      signal: ctrl.signal,
      onProgress: handleProgress
    })
    result.value = series
    if (retainedProjects.length > 0) {
      message.value = {
        en: `These old projects could not be removed: ${retainedProjects.join(', ')}.`,
        zh: `以下旧项目未能删除：${retainedProjects.join('、')}。`
      }
    }
    phase.value = 'done'
  } catch (e) {
    if (ctrl.signal.aborted && e === ctrl.signal.reason) {
      phase.value = 'cancelled'
    } else fail(e)
  } finally {
    if (data.target != null) invalidateCourses(data.target.series.id)
  }
}

function handleCancel() {
  if (phase.value === 'importing') {
    if (!canCancel.value) return
    // The import stops and undoes what it wrote; the dialog stays to tell how that went.
    cancelling.value = true
    ctrl.abort(new Cancelled('import cancelled'))
    return
  }
  ctrl.abort(new Cancelled('import cancelled'))
  emit('cancelled')
}

function handleClose() {
  if (running.value) return
  if (phase.value === 'done' && result.value != null) emit('resolved', result.value)
  else emit('cancelled')
}

function handleBeforeUnload(e: BeforeUnloadEvent) {
  if (running.value) e.preventDefault()
}
onMounted(() => window.addEventListener('beforeunload', handleBeforeUnload))
onUnmounted(() => {
  window.removeEventListener('beforeunload', handleBeforeUnload)
  if (running.value) ctrl.abort(new Cancelled('import dialog closed'))
})

const title = computed(() => {
  const courseSeries = target.value?.series ?? props.courseSeries
  return courseSeries == null
    ? i18n.t({ en: 'Import as a new course series', zh: '导入为新的课程系列' })
    : i18n.t({ en: `Import into "${courseSeries.title}"`, zh: `导入到“${courseSeries.title}”` })
})

/** What confirming the import would change, sentence by sentence. */
const changes = computed<LocaleMessage[]>(() => {
  const content = archive.value
  if (content == null) return []
  const fileTitle = content.series.title
  const courseCount = content.courses.length
  const unitCount = content.units.length
  const kind = courseKindNames[content.series.kind]
  const sentences: LocaleMessage[] = [
    {
      en: `“${fileTitle}” · ${kind.en} · ${courseCount} ${courseCount === 1 ? 'course' : 'courses'} · ${unitCount} ${unitCount === 1 ? 'unit' : 'units'}`,
      zh: `“${fileTitle}” · ${kind.zh} · ${courseCount} 门课程 · ${unitCount} 个单元`
    }
  ]
  if (target.value == null) {
    sentences.push({
      en: 'A new series and its course projects will be created in your account.',
      zh: '将在你的账号下创建新系列及其中的课程项目。'
    })
  } else {
    sentences.push(
      {
        en: `The file will replace the title, description, cover, units, and courses of “${target.value.series.title}”. The series will keep its current position.`,
        zh: `文件中的标题、简介、封面、单元和课程将替换“${target.value.series.title}”的对应内容。该系列在列表中的位置保留。`
      },
      { en: 'This cannot be undone.', zh: '此操作不可撤销。' }
    )
  }
  return sentences
})

const summary = computed<LocaleMessage | null>(() => {
  const imported = result.value
  if (imported == null) return null
  const count = imported.courses.length
  return {
    en: `Imported "${imported.title}" with ${count} ${count === 1 ? 'course' : 'courses'}.`,
    zh: `已导入“${imported.title}”，共 ${count} 门课程。`
  }
})
</script>

<template>
  <UIModal
    :radar="{ name: 'course-series-import-modal', desc: 'Dialog showing the import of a course series file' }"
    :visible="visible"
    :mask-closable="false"
    @update:visible="handleClose"
  >
    <div class="flex flex-col">
      <header class="flex h-14 items-center px-6">
        <h2 class="m-0 flex-1 truncate text-xl font-normal text-title">{{ title }}</h2>
      </header>
      <div class="flex max-h-[60vh] flex-col gap-5 overflow-y-auto border-t border-dividing-line-2 px-6 py-5">
        <CourseSeriesFileSteps :steps="steps" :progress="progress" />

        <div
          v-if="phase === 'confirming' && archive != null"
          class="flex flex-col gap-2 rounded-md bg-grey-300 p-4 text-grey-900"
        >
          <p v-for="(sentence, i) in changes" :key="i" class="m-0">{{ $t(sentence) }}</p>
          <div v-if="target != null && target.courses.length > 0" class="rounded-md bg-danger-100 p-3 text-danger-main">
            <p>
              {{
                $t({
                  en: 'Importing this file will delete the following course projects.',
                  zh: `以下 ${target.courses.length} 个现有课程项目将被删除：`
                })
              }}
            </p>
            <ul class="mt-2 list-disc pl-5">
              <li v-for="course in target.courses" :key="course.id">
                {{ course.displayName }} ({{ course.owner }}/{{ course.name }})
              </li>
            </ul>
          </div>
          <p v-if="archive.projects.length > 0">
            {{
              $t({
                en: 'Sample games will be copied into your account and published so learners can use them. The courses will link to those copies.',
                zh: `包内的 ${archive.projects.length} 个示例项目将复制到你的账号并发布，供学员使用。课程中的链接将指向这些副本。`
              })
            }}
          </p>
          <div v-if="archive.courses.length > 0" class="flex flex-col gap-1">
            <UICheckbox
              v-model:checked="createReleases"
              v-radar="{ name: 'create-releases-checkbox', desc: 'Publish the imported courses' }"
            >
              {{
                $t({
                  en: 'Create an initial release for every imported course',
                  zh: '为本次导入的每门课程创建首次发布'
                })
              }}
            </UICheckbox>
            <p class="text-sm text-grey-700">
              {{
                createReleases
                  ? $t({ en: 'Every imported course will be public.', zh: '本次导入的所有课程都将公开。' })
                  : $t({ en: 'The imported courses will be private drafts.', zh: '本次导入的课程将保存为私有草稿。' })
              }}
            </p>
          </div>
        </div>

        <p v-if="phase === 'importing' && cancelling" class="m-0 text-grey-700">
          {{ $t({ en: 'Cancelling, and undoing what was written…', zh: '正在取消，并撤销已写入的内容…' }) }}
        </p>

        <div v-if="phase === 'done'" class="flex flex-col gap-2 rounded-md bg-green-100 p-4 text-grey-900">
          <p class="m-0">{{ summary != null ? $t(summary) : '' }}</p>
          <p v-if="message != null" class="m-0 text-yellow-700">{{ $t(message) }}</p>
        </div>

        <p v-if="phase === 'cancelled'" class="m-0 rounded-md bg-grey-300 p-4 text-grey-900">
          {{
            $t({
              en: 'The import was cancelled, and what it wrote was undone.',
              zh: '导入已取消，已写入的内容都已撤销。'
            })
          }}
        </p>

        <div v-if="phase === 'failed' && message != null" class="flex flex-col gap-2 rounded-md bg-danger-100 p-4">
          <p class="m-0 text-danger-main">{{ $t(message) }}</p>
        </div>
      </div>
      <footer class="flex justify-end gap-3 border-t border-dividing-line-2 px-6 py-4">
        <UIButton
          v-if="running || phase === 'confirming'"
          v-radar="{ name: 'cancel-button', desc: 'Click to cancel the import' }"
          type="neutral"
          :disabled="!canCancel && phase !== 'confirming'"
          @click="handleCancel"
        >
          {{ $t({ en: 'Cancel', zh: '取消' }) }}
        </UIButton>
        <UIButton
          v-if="phase === 'confirming'"
          v-radar="{ name: 'import-button', desc: 'Click to import the file' }"
          type="primary"
          @click="handleImport"
        >
          {{ $t({ en: 'Import', zh: '导入' }) }}
        </UIButton>
        <UIButton
          v-if="!running && phase !== 'confirming'"
          v-radar="{ name: 'close-button', desc: 'Click to close the dialog' }"
          type="primary"
          @click="handleClose"
        >
          {{ phase === 'done' ? $t({ en: 'Done', zh: '完成' }) : $t({ en: 'Close', zh: '关闭' }) }}
        </UIButton>
      </footer>
      <p
        v-if="phase === 'importing' && !canCancel && !cancelling && progress.step !== 'undo'"
        class="m-0 px-6 pb-4 text-right text-sm text-grey-700"
      >
        {{
          $t({
            en: 'Almost done: the import can no longer be cancelled.',
            zh: '即将完成，已无法取消。'
          })
        }}
      </p>
    </div>
  </UIModal>
</template>
