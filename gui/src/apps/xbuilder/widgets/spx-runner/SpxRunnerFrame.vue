<template>
  <UIConfigProvider :config="uiConfig">
    <UIMessageProvider>
      <UIModalProvider>
        <div
          ref="rootRef"
          class="relative flex h-full w-full flex-col overflow-hidden rounded-md border border-black/15 bg-white"
        >
          <div class="absolute top-3 right-3 z-100 flex gap-2">
            <button
              v-if="!running"
              :disabled="!runnable"
              class="cursor-pointer rounded-full border-none bg-primary-main px-3 py-1 text-sm font-medium text-white shadow-sm transition-opacity disabled:cursor-not-allowed disabled:opacity-50"
              @click="handleRun"
            >
              {{ $t({ en: 'Run', zh: '运行' }) }}
            </button>
            <button
              v-else
              class="cursor-pointer rounded-full border-none bg-red-main px-3 py-1 text-sm font-medium text-white shadow-sm transition-opacity"
              @click="handleStop"
            >
              {{ $t({ en: 'Stop', zh: '停止' }) }}
            </button>
          </div>

          <div class="relative h-full w-full flex-1">
            <ProjectRunner
              v-if="project != null"
              ref="runner"
              :project="project"
              @exit="handleExit"
              @state-change="handleRunnerStateChange"
            />
            <UILoading v-if="isLoading" cover mask="solid" />
            <UIError v-else-if="error != null" cover :retry="refetch">
              {{ $t(error.userMessage) }}
            </UIError>
          </div>
        </div>
      </UIModalProvider>
    </UIMessageProvider>
  </UIConfigProvider>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useQuery } from '@/utils/query'
import { useI18n, type LocaleMessage } from '@/utils/i18n'
import { capture } from '@/utils/exception'
import { untilNotNull } from '@/utils/utils'
import { cloudHelpers } from '@/models/common/cloud'
import { GameProject } from '@/models/game/project'
import { UIConfigProvider, UIMessageProvider, UIModalProvider, UIError, UILoading, type Config } from '@/components/ui'
import ProjectRunner, { type State as ProjectRunnerState } from '@/components/project/game/runner/ProjectRunner.vue'
import { getUIConfig } from '@/setup'
import { connectFrameBridge, toRunnerError } from './frame-bridge'
import type { SpxRunnerCommand, SpxRunnerState } from './protocol'

const props = defineProps<{
  owner: string
  name: string
  /** Origin of the embedding page, or `null` when the frame is opened directly. */
  parentOrigin: string | null
}>()

const loadFailedMessage: LocaleMessage = { en: 'Failed to load the project', zh: '加载项目失败' }
const runFailedMessage: LocaleMessage = { en: 'Failed to run project', zh: '项目运行失败' }

const i18n = useI18n()
const uiConfig = computed<Config>(() => getUIConfig(i18n))

const rootRef = ref<HTMLElement>()
const runner = ref<InstanceType<typeof ProjectRunner>>()
const runnerState = shallowRef<ProjectRunnerState>({ type: 'initial' })
/** Whether the game has exited by itself after it started running. */
const exited = ref(false)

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
    const serialized = await cloudHelpers.load(owner, name, true)
    await project.load(serialized)
    return project
  },
  failureSummaryMessage: loadFailedMessage
})

const state = computed<SpxRunnerState>(() => {
  if (isLoading.value) return { type: 'loading' }
  if (error.value != null) return { type: 'failed', error: toRunnerError(error.value, loadFailedMessage) }
  const s = runnerState.value
  switch (s.type) {
    case 'initial':
      return { type: 'idle' }
    case 'starting':
      return { type: 'starting', progress: s.progress.percentage }
    case 'running':
      return exited.value ? { type: 'idle' } : { type: 'running' }
    case 'failed':
      return { type: 'failed', error: toRunnerError(s.err, runFailedMessage) }
  }
  throw new Error('unexpected runner state')
})

const running = computed(() => state.value.type === 'starting' || state.value.type === 'running')
const runnable = computed(() => project.value != null && !isLoading.value && error.value == null)

function handleRunnerStateChange(s: ProjectRunnerState) {
  runnerState.value = s
}

async function ensureRunner() {
  if (error.value != null) throw error.value
  return untilNotNull(runner)
}

async function run() {
  const r = await ensureRunner()
  if (running.value) return
  exited.value = false
  const promise = r.run()
  // Keyboard input should go to the game, including runs started by the embedding page.
  rootRef.value?.querySelector('iframe')?.focus()
  await promise
}

async function stop() {
  const r = await ensureRunner()
  await r.stop()
  exited.value = false
}

async function handleCommand(command: SpxRunnerCommand) {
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
  stop().catch((err) => capture(err, 'SpxRunnerFrame stop error'))
}

function handleExit() {
  exited.value = true
}

const bridge =
  props.parentOrigin == null
    ? null
    : connectFrameBridge({ self: window, parentOrigin: props.parentOrigin, handleCommand })
// `state` may be recomputed with an equal value, so compare serialized states to avoid duplicate events.
watch(
  () => JSON.stringify(state.value),
  () => bridge?.postState(state.value),
  { immediate: true }
)
onBeforeUnmount(() => bridge?.dispose())
</script>
