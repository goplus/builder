<template>
  <UIConfigProvider :config="uiConfig">
    <UIMessageProvider>
      <UIModalProvider>
        <div class="relative h-full w-full overflow-hidden bg-white">
          <ProjectRunner v-if="project != null" ref="runner" :project="project" @exit="handleExit" />
          <button
            v-if="controls && runnable && !running"
            class="absolute top-1/2 left-1/2 z-100 flex -translate-x-1/2 -translate-y-1/2 cursor-pointer items-center gap-2 rounded-full border-none bg-primary-main px-6 py-3 text-lg font-medium text-white shadow-md transition-opacity hover:opacity-90"
            @click="handleRun"
          >
            <UIIcon type="play" class="size-6" />
            {{ $t({ en: 'Run', zh: '运行' }) }}
          </button>
          <button
            v-if="controls && running"
            class="absolute top-3 right-3 z-100 cursor-pointer rounded-full border-none bg-red-main px-3 py-1 text-sm font-medium text-white shadow-sm transition-opacity hover:opacity-90"
            @click="handleStop"
          >
            {{ $t({ en: 'Stop', zh: '停止' }) }}
          </button>
          <UILoading v-if="isLoading" cover mask="solid" />
          <UIError v-else-if="error != null" cover :retry="refetch">
            {{ $t(error.userMessage) }}
          </UIError>
        </div>
      </UIModalProvider>
    </UIMessageProvider>
  </UIConfigProvider>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useQuery } from '@/utils/query'
import { useI18n, type LocaleMessage } from '@/utils/i18n'
import { Cancelled, capture, DefaultException } from '@/utils/exception'
import { until, untilNotNull } from '@/utils/utils'
import { cloudHelpers, getPublishedContent } from '@/models/common/cloud'
import { GameProject } from '@/models/game/project'
import {
  UIConfigProvider,
  UIMessageProvider,
  UIModalProvider,
  UIError,
  UIIcon,
  UILoading,
  type Config
} from '@/components/ui'
import ProjectRunner from '@/components/project/game/runner/ProjectRunner.vue'
import { getUIConfig } from '@/setup'
import { connectFrameBridge, toRunnerError } from './frame-bridge'
import type { XBuilderRunnerCommand, XBuilderRunnerState } from './protocol'

const props = defineProps<{
  owner: string
  name: string
  /** Origin of the embedding page, or `null` when the frame is opened directly. */
  parentOrigin: string | null
}>()

const loadFailedMessage: LocaleMessage = { en: 'Failed to load the project', zh: '加载项目失败' }
const runFailedMessage: LocaleMessage = { en: 'Failed to run project', zh: '项目运行失败' }
const notPublishedMessage: LocaleMessage = { en: 'The project is not published', zh: '项目尚未发布' }

const i18n = useI18n()
const uiConfig = computed<Config>(() => getUIConfig(i18n))

const runner = ref<InstanceType<typeof ProjectRunner>>()
/** Whether the game has exited by itself after it started running. */
const exited = ref(false)
/** Built-in controls are shown by default only when the frame is opened directly. */
const controls = ref(props.parentOrigin == null)

const {
  data: project,
  isLoading,
  error,
  refetch
} = useQuery({
  queryFn: async () => {
    const { owner, name } = props
    if (owner === '' || name === '') throw new Error('owner and name required')

    const project = new GameProject()
    // Any site can embed the frame, so only published projects are loaded, even if the visitor can see more.
    const serialized = await cloudHelpers.load(owner, name, (data) => {
      if (getPublishedContent(data) == null) throw new DefaultException(notPublishedMessage)
      return true
    })
    await project.load(serialized)
    return project
  },
  failureSummaryMessage: loadFailedMessage
})

const state = computed<XBuilderRunnerState>(() => {
  if (isLoading.value) return { type: 'loading' }
  if (error.value != null) return { type: 'failed', error: toRunnerError(error.value, loadFailedMessage) }
  const s = runner.value?.state ?? { type: 'initial' }
  switch (s.type) {
    case 'initial':
      return { type: 'idle' }
    case 'starting':
      return { type: 'starting', progress: s.progress.percentage }
    case 'running':
      return exited.value ? { type: 'exited' } : { type: 'running' }
    case 'failed':
      return { type: 'failed', error: toRunnerError(s.err, runFailedMessage) }
  }
  throw new Error('unexpected runner state')
})

const running = computed(() => state.value.type === 'starting' || state.value.type === 'running')
const runnable = computed(() => project.value != null && !isLoading.value && error.value == null)

async function ensureRunner() {
  // Commands may arrive while the project is loading.
  await until(() => !isLoading.value)
  if (error.value != null) throw error.value
  return untilNotNull(runner)
}

async function run() {
  const r = await ensureRunner()
  if (running.value) return
  exited.value = false
  const promise = r.run()
  // Keyboard input should go to the game, including runs started by the embedding page.
  r.focus()
  try {
    await promise
  } catch (err) {
    // A stop during startup cancels the run, which is not a failure.
    if (err instanceof Cancelled) return
    throw err
  }
}

/** Whether a stop is in progress. Stopping makes the game exit, which should not be reported as `exited`. */
let stopping = false

async function stop() {
  const r = await ensureRunner()
  stopping = true
  try {
    await r.stop()
  } finally {
    stopping = false
  }
  exited.value = false
}

async function handleCommand(command: XBuilderRunnerCommand) {
  switch (command) {
    case 'run':
      return run()
    case 'stop':
      return stop()
    case 'rerun':
      await stop()
      return run()
  }
}

function handleRun() {
  // Failures are reflected in the runner state.
  run().catch(() => {})
}

function handleStop() {
  stop().catch((err) => capture(err, 'XBuilderRunnerFrame stop error'))
}

function handleExit() {
  if (!stopping) exited.value = true
}

const bridge =
  props.parentOrigin == null
    ? null
    : connectFrameBridge(window, props.parentOrigin, handleCommand, (visible) => (controls.value = visible))
// `state` may be recomputed with an equal value. The element ignores such repeats.
watch(state, (s) => bridge?.postState(s), { immediate: true })
onBeforeUnmount(() => bridge?.dispose())
</script>
