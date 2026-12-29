<script lang="ts" setup>
/**
 * Import a course file, into a course or as a new one, showing each step as it goes: the file is read and
 * checked, what it would change is confirmed, and then it is imported. It can be cancelled until the course is switched
 * to the imported lessons; what was written by then is undone.
 */
import { computed, onMounted, onUnmounted, ref, shallowRef } from 'vue'
import { useI18n, type LocaleMessage } from '@/utils/i18n'
import { Cancelled, capture, DefaultException, Exception } from '@/utils/exception'
import { getCourse, listAllCourseLessons, type Course } from '@/apis/course'
import { useLessonChangesInCourse, type CourseWithLessons } from '@/stores/course'
import { useSignedIn } from '@/stores/user'
import { UIButton, UICheckbox, UIIcon, UIModalDialog } from '@/components/ui'
import CourseFileSteps, { type StepStatus } from './CourseFileSteps.vue'
import {
  importCourseFile,
  readCourseFile,
  type CourseFileProgress,
  type CourseFileStep,
  type CourseArchive
} from './course-file'
import { courseKindNames } from './kind'

const props = defineProps<{
  visible: boolean
  file: File
  /** The course to import into, replacing its lessons, or null to import as a new course. */
  course: Course | null
  /** The `order` of a new course. */
  newCourseOrder: number
}>()

const emit = defineEmits<{
  cancelled: []
  resolved: [result: Course]
}>()

const i18n = useI18n()
const signedIn = useSignedIn()
const { invalidateLessons } = useLessonChangesInCourse()

type Phase = 'reading' | 'confirming' | 'importing' | 'done' | 'cancelled' | 'failed'
const phase = ref<Phase>('reading')
const progress = shallowRef<CourseFileProgress>({ step: 'read', done: 0, total: 0, files: null })
const prepared = shallowRef<{
  archive: CourseArchive
  target: CourseWithLessons | null
} | null>(null)
const archive = computed(() => prepared.value?.archive ?? null)
const target = computed(() => prepared.value?.target ?? null)
const deletionSummary = computed<LocaleMessage>(() => {
  const count = target.value?.lessons.length ?? 0
  return {
    en: `Importing this file will delete ${count} lesson ${count === 1 ? 'project' : 'projects'}.`,
    zh: `将删除 ${count} 节课对应的项目。`
  }
})
const result = shallowRef<Course | null>(null)
const message = shallowRef<LocaleMessage | null>(null)
const cancelling = ref(false)
const createReleases = ref(false)
const ctrl = new AbortController()

const running = computed(() => phase.value === 'reading' || phase.value === 'importing')
// Once the course may hold the imported lessons, stopping would leave the import part done.
const canCancel = computed(
  () =>
    !cancelling.value &&
    (phase.value === 'reading' || (phase.value === 'importing' && progress.value.step === 'upload'))
)

const stepLabels: Record<CourseFileStep, LocaleMessage> = {
  read: { en: 'Read the file', zh: '读取文件' },
  check: { en: 'Check the lessons', zh: '检查要导入的课' },
  upload: { en: 'Upload and create the projects', zh: '上传并创建项目' },
  commit: { en: 'Update the course', zh: '更新课程' },
  cleanup: { en: 'Delete the old lessons', zh: '删除原有的课' },
  undo: { en: 'Undo what was written', zh: '撤销已写入的内容' },
  download: { en: 'Download', zh: '下载' },
  pack: { en: 'Pack', zh: '打包' }
}

/** The step under way when the import failed or was cancelled, before any undoing. */
const interrupted = ref<CourseFileStep | null>(null)

const steps = computed(() => {
  const keys: CourseFileStep[] = ['read', 'check']
  if (archive.value != null && phase.value !== 'confirming') {
    keys.push('upload')
    if (progress.value.step === 'undo' || (cancelling.value && phase.value === 'importing')) {
      // A commit found not to have taken is undone too, and stays listed as the step that failed.
      if (interrupted.value === 'commit') keys.push('commit')
      keys.push('undo')
    } else {
      keys.push('commit')
      if (target.value != null && target.value.lessons.length > 0) keys.push('cleanup')
    }
  }
  const current = interrupted.value ?? progress.value.step
  const currentIndex = keys.indexOf(current)
  return keys.map((step, index) => ({ step, label: stepLabels[step], status: statusOf(step, index, currentIndex) }))
})

function statusOf(step: CourseFileStep, index: number, currentIndex: number): StepStatus {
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

function handleProgress(p: CourseFileProgress) {
  if (p.step === 'undo' && interrupted.value == null) interrupted.value = progress.value.step
  progress.value = p
}

function fail(e: unknown) {
  if (e instanceof Exception && e.userMessage != null) {
    message.value = e.userMessage
  } else {
    capture(e, 'failed to import course file')
    message.value = { en: 'Failed to import the course file', zh: '导入课程文件失败' }
  }
  phase.value = 'failed'
}

onMounted(async () => {
  try {
    const { signal } = ctrl
    const content = await readCourseFile(props.file, { signal, onProgress: handleProgress })
    signal.throwIfAborted()
    const destination = props.course
    if (destination != null) {
      handleProgress({ step: 'check', done: 0, total: 0, files: null })
      const [course, lessons] = await Promise.all([
        getCourse(destination.id, signal),
        listAllCourseLessons(destination.id, signal)
      ])
      signal.throwIfAborted()
      if (course.kind !== content.course.kind) {
        const from = courseKindNames[content.course.kind]
        const to = courseKindNames[course.kind]
        throw new DefaultException({
          en: `A ${from.en} course file cannot replace a ${to.en} course.`,
          zh: `${from.zh}课程文件无法替换${to.zh}课程。`
        })
      }
      prepared.value = { archive: content, target: { course, lessons } }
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
    const { course, retainedProjects } = await importCourseFile(data.archive, {
      owner,
      target: data.target,
      newCourseOrder: props.newCourseOrder,
      createReleases: createReleases.value,
      signal: ctrl.signal,
      onProgress: handleProgress
    })
    result.value = course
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
    if (data.target != null) invalidateLessons(data.target.course.id)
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
  const course = target.value?.course ?? props.course
  return course == null
    ? i18n.t({ en: 'Import as a new course', zh: '导入为新的课程' })
    : i18n.t({ en: `Import into "${course.title}"`, zh: `导入到“${course.title}”` })
})

/** What confirming the import would change, sentence by sentence. */
const changes = computed<LocaleMessage[]>(() => {
  const content = archive.value
  if (content == null) return []
  const fileTitle = content.course.title
  const lessonCount = content.lessons.length
  const unitCount = content.units.length
  const kind = courseKindNames[content.course.kind]
  const sentences: LocaleMessage[] = [
    {
      en: `“${fileTitle}” · ${kind.en} · ${lessonCount} ${lessonCount === 1 ? 'lesson' : 'lessons'} · ${unitCount} ${unitCount === 1 ? 'unit' : 'units'}`,
      zh: `“${fileTitle}” · ${kind.zh} · ${lessonCount} 节课 · ${unitCount} 个单元`
    }
  ]
  if (target.value == null) {
    sentences.push({
      en: 'A new course and its lesson projects will be created in your account.',
      zh: '将在你的账号下创建新课程及各课对应的项目。'
    })
  } else {
    sentences.push(
      {
        en: `The file will replace the title, description, cover, units, and lessons of “${target.value.course.title}”. The course will keep its current position.`,
        zh: `文件中的标题、描述、封面、单元和课将替换“${target.value.course.title}”的对应内容。该课程在列表中的位置保留。`
      },
      { en: 'This cannot be undone.', zh: '此操作不可撤销。' }
    )
  }
  return sentences
})

const summary = computed<LocaleMessage | null>(() => {
  const imported = result.value
  if (imported == null) return null
  const count = imported.lessons.length
  return {
    en: `Imported "${imported.title}" with ${count} ${count === 1 ? 'lesson' : 'lessons'}.`,
    zh: `已导入“${imported.title}”，共 ${count} 节课。`
  }
})
</script>

<template>
  <UIModalDialog
    :radar="{ name: 'course-import-modal', desc: 'Dialog showing the import of a course file' }"
    :visible="visible"
    :mask-closable="false"
    @update:visible="handleClose"
  >
    <div class="flex flex-col">
      <header class="flex h-14 items-center px-6">
        <h2 class="m-0 flex-1 truncate text-xl font-normal text-title">{{ title }}</h2>
      </header>
      <div class="flex max-h-[60vh] flex-col gap-5 overflow-y-auto border-t border-dividing-line-2 px-6 py-5">
        <CourseFileSteps :steps="steps" :progress="progress" />

        <div
          v-if="phase === 'confirming' && archive != null"
          class="flex flex-col gap-2 rounded-md bg-grey-300 p-4 text-grey-900"
        >
          <p v-for="(sentence, i) in changes" :key="i" class="m-0">{{ $t(sentence) }}</p>
          <details
            v-if="target != null && target.lessons.length > 0"
            class="group rounded-md bg-danger-100 text-danger-main"
          >
            <summary
              v-radar="{
                name: 'lesson-project-deletions-toggle',
                label: $t(deletionSummary),
                desc: 'Expand or collapse the full list of lesson projects to delete'
              }"
              class="lesson-deletion-summary flex cursor-pointer items-center gap-3 rounded-md p-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger-main"
            >
              <span class="min-w-0 flex-1 line-clamp-2">{{ $t(deletionSummary) }}</span>
              <UIIcon type="arrowDown" class="shrink-0 group-open:rotate-180" aria-hidden="true" />
            </summary>
            <ul class="m-0 list-disc space-y-1 pr-3 pb-3 pl-8">
              <li v-for="lesson in target.lessons" :key="lesson.id" class="break-words">
                {{ lesson.displayName }} ({{ lesson.owner }}/{{ lesson.name }})
              </li>
            </ul>
          </details>
          <p v-if="archive.projects.length > 0">
            {{
              $t({
                en: 'Sample games will be copied into your account and published so learners can use them. The lessons will link to those copies.',
                zh: `包内的 ${archive.projects.length} 个示例项目将复制到你的账号并发布，供学员使用。课程中的链接将指向这些副本。`
              })
            }}
          </p>
          <div
            v-if="archive.lessons.length > 0"
            class="flex flex-col gap-1"
            :class="{ 'mt-2': target != null && target.lessons.length > 0 }"
          >
            <UICheckbox
              v-model:checked="createReleases"
              v-radar="{ name: 'create-releases-checkbox', desc: 'Publish the imported lessons' }"
            >
              {{
                $t({
                  en: 'Publish all lessons on import',
                  zh: '导入时发布每一节课'
                })
              }}
            </UICheckbox>
            <p class="text-sm text-grey-700">
              {{
                createReleases
                  ? $t({ en: 'Every imported lesson will be public.', zh: '本次导入的课都将公开。' })
                  : $t({ en: 'The imported lessons will be private drafts.', zh: '本次导入的课将保存为私有草稿。' })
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
          {{ target == null ? $t({ en: 'Import', zh: '导入' }) : $t({ en: 'Import and replace', zh: '导入并替换' }) }}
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
  </UIModalDialog>
</template>

<style scoped>
.lesson-deletion-summary {
  list-style: none;
}

.lesson-deletion-summary::-webkit-details-marker {
  display: none;
}
</style>
