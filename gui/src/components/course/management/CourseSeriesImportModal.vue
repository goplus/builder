<script setup lang="ts">
import { onMounted, onUnmounted, ref, shallowRef } from 'vue'
import { Cancelled, capture, DefaultException, Exception } from '@/utils/exception'
import type { LocaleMessage } from '@/utils/i18n'
import { useQueryCache } from '@/utils/query'
import type { CourseSeries, CourseSeriesDetail } from '@/apis/course-series'
import { useSignedIn } from '@/stores/user'
import { UIButton, UICheckbox, UIModal } from '@/components/ui'
import { readCourseSeriesFile, type SeriesArchive } from './course-series-file'
import { importCourseSeriesFile } from './course-series-import'
import { courseKindNames } from './kind'

const props = defineProps<{ visible: boolean; file: File; target: CourseSeriesDetail | null; newSeriesOrder: number }>()
const emit = defineEmits<{ cancelled: []; resolved: [series: CourseSeries] }>()
const signedIn = useSignedIn()
const queryCache = useQueryCache()
const archive = shallowRef<SeriesArchive | null>(null)
const phase = ref<'reading' | 'confirming' | 'importing' | 'cancelling' | 'committing' | 'done' | 'failed'>('reading')
const progress = shallowRef<{ completed: number; total: number } | null>(null)
const createReleases = ref(false)
const message = shallowRef<LocaleMessage | null>(null)
const result = shallowRef<CourseSeries | null>(null)
const ctrl = new AbortController()

function fail(error: unknown) {
  phase.value = 'failed'
  if (error instanceof Exception && error.userMessage != null) {
    message.value = error.userMessage
  } else {
    capture(error, 'failed to import course series file')
    message.value = { en: 'Failed to import the series file.', zh: '导入课程系列文件失败。' }
  }
}

onMounted(async () => {
  try {
    const content = await readCourseSeriesFile(props.file, ctrl.signal)
    ctrl.signal.throwIfAborted()
    if (props.target != null && props.target.kind !== content.series.kind) {
      const from = courseKindNames[content.series.kind]
      const to = courseKindNames[props.target.kind]
      throw new DefaultException({
        en: `A ${from.en} series file cannot replace a ${to.en} series.`,
        zh: `${from.zh}课程系列文件无法替换${to.zh}课程系列。`
      })
    }
    archive.value = content
    phase.value = 'confirming'
  } catch (error) {
    if (!ctrl.signal.aborted) fail(error)
  }
})

async function submit() {
  if (phase.value !== 'confirming' || archive.value == null) return
  const owner = signedIn.username
  if (owner == null) {
    fail(new DefaultException({ en: 'Sign in to import courses.', zh: '请先登录再导入课程。' }))
    return
  }
  phase.value = 'importing'
  try {
    const { series, retainedProjects } = await importCourseSeriesFile(
      archive.value,
      {
        owner,
        target: props.target,
        newSeriesOrder: props.newSeriesOrder,
        createReleases: createReleases.value,
        onProgress(completed, total) {
          progress.value = { completed, total }
        },
        onCommit() {
          phase.value = 'committing'
        }
      },
      ctrl.signal
    )
    result.value = series
    if (retainedProjects.length > 0) {
      message.value = {
        en: `These old projects could not be removed: ${retainedProjects.join(', ')}.`,
        zh: `以下旧项目未能删除：${retainedProjects.join('、')}。`
      }
    }
    phase.value = 'done'
  } catch (error) {
    if (ctrl.signal.aborted && error === ctrl.signal.reason) {
      emit('cancelled')
    } else fail(error)
  } finally {
    if (props.target != null) queryCache.invalidate(['course-series', props.target.id])
  }
}

function close() {
  if (phase.value === 'committing' || phase.value === 'cancelling') return
  if (phase.value === 'importing') {
    phase.value = 'cancelling'
    ctrl.abort(new Cancelled('cancelled import'))
    return
  }
  ctrl.abort(new Cancelled('import dialog closed'))
  if (result.value != null) emit('resolved', result.value)
  else emit('cancelled')
}

function beforeUnload(event: BeforeUnloadEvent) {
  if (phase.value === 'importing' || phase.value === 'cancelling' || phase.value === 'committing')
    event.preventDefault()
}
onMounted(() => window.addEventListener('beforeunload', beforeUnload))
onUnmounted(() => {
  window.removeEventListener('beforeunload', beforeUnload)
  ctrl.abort(new Cancelled('import dialog closed'))
})
</script>

<template>
  <UIModal
    :radar="{ name: 'course-series-import-modal', desc: 'Import a course series file' }"
    :visible="visible"
    :mask-closable="false"
    @update:visible="close"
  >
    <div class="flex flex-col">
      <header class="flex h-14 items-center px-6">
        <h2 class="m-0 text-xl font-normal text-title">{{ $t({ en: 'Import course series', zh: '导入课程系列' }) }}</h2>
      </header>
      <div class="flex max-h-[60vh] flex-col gap-4 overflow-y-auto border-y border-dividing-line-2 px-6 py-5">
        <p v-if="phase === 'reading'" role="status">
          {{ $t({ en: 'Reading the series file…', zh: '正在读取课程系列文件…' }) }}
        </p>
        <template v-if="phase === 'confirming' && archive != null">
          <p>
            {{
              $t({
                en: `“${archive.series.title}” · ${courseKindNames[archive.series.kind].en} · ${archive.courses.length} ${archive.courses.length === 1 ? 'course' : 'courses'} · ${archive.units.length} ${archive.units.length === 1 ? 'unit' : 'units'}`,
                zh: `“${archive.series.title}” · ${courseKindNames[archive.series.kind].zh} · ${archive.courses.length} 门课程 · ${archive.units.length} 个单元`
              })
            }}
          </p>
          <p v-if="target == null">
            {{
              $t({
                en: 'A new series and its course projects will be created in your account.',
                zh: '将在你的账号下创建新系列及其中的课程项目。'
              })
            }}
          </p>
          <template v-else>
            <p>
              {{
                $t({
                  en: `The file will replace the title, description, cover, units, and courses of “${target.title}”. The series will keep its current position.`,
                  zh: `文件中的标题、简介、封面、单元和课程将替换“${target.title}”的对应内容。该系列在列表中的位置保留。`
                })
              }}
            </p>
            <div v-if="target.courses.length > 0" class="rounded-md bg-danger-100 p-3 text-danger-main">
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
          </template>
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
        </template>
        <p v-if="phase === 'importing'" role="status">
          {{
            progress != null && progress.total > 0
              ? $t({
                  en: `Creating projects… (${progress.completed}/${progress.total})`,
                  zh: `正在创建项目…（${progress.completed}/${progress.total}）`
                })
              : $t({ en: 'Preparing the import…', zh: '正在准备导入…' })
          }}
        </p>
        <p v-if="phase === 'cancelling'" role="status">
          {{ $t({ en: 'Cancelling and cleaning up imported items…', zh: '正在取消导入并清理已创建的项目和系列…' }) }}
        </p>
        <p v-if="phase === 'committing'" role="status">
          {{ $t({ en: 'Finishing the series import…', zh: '正在完成课程系列导入…' }) }}
        </p>
        <p v-if="phase === 'done' && result != null" role="status">
          {{ $t({ en: `Imported “${result.title}”.`, zh: `已导入“${result.title}”。` }) }}
        </p>
        <p v-if="message != null" role="alert" class="text-danger-main">{{ $t(message) }}</p>
      </div>
      <footer class="flex justify-end gap-3 px-6 py-4">
        <UIButton
          v-radar="{ name: 'close-button', desc: 'Close the import dialog' }"
          :disabled="phase === 'committing' || phase === 'cancelling'"
          type="neutral"
          @click="close"
        >
          {{
            phase === 'done'
              ? $t({ en: 'Done', zh: '完成' })
              : phase === 'failed'
                ? $t({ en: 'Close', zh: '关闭' })
                : $t({ en: 'Cancel', zh: '取消' })
          }}
        </UIButton>
        <UIButton
          v-if="phase === 'confirming'"
          v-radar="{ name: 'import-button', desc: 'Confirm course series import' }"
          type="primary"
          @click="submit"
        >
          {{
            target == null
              ? $t({ en: 'Import', zh: '导入' })
              : $t({ en: 'Replace series contents', zh: '替换系列内容' })
          }}
        </UIButton>
      </footer>
    </div>
  </UIModal>
</template>
