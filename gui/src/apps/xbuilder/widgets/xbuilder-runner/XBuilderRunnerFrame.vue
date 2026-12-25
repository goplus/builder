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
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useQuery } from '@/utils/query'
import { useI18n, type LocaleMessage } from '@/utils/i18n'
import { capture, DefaultException } from '@/utils/exception'
import { getPublishedContent } from '@/apis/project'
import { cloudStorage } from '@/models/common/cloud/storage'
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
import type { XBuilderRunnerIntent, XBuilderRunnerState } from './protocol'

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
    const cloudProject = await cloudStorage.open(owner, name)
    if (getPublishedContent(cloudProject.projectData) == null) throw new DefaultException(notPublishedMessage)
    project.setKey('project:' + cloudProject.projectData.id)
    await project.load(await cloudProject.getProject({ preferPublished: true }))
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

/** The latest intent, from the embedding page or the built-in controls. */
const intent = shallowRef<XBuilderRunnerIntent>({ playing: false, restart: 0 })
let appliedRestart = 0
/** Whether a stop is in progress. Stopping makes the game exit, which should not be reported as `exited`. */
let stopping = false
let reconciling = false

function setIntent(value: XBuilderRunnerIntent) {
  intent.value = value
  reconcile().catch((err) => capture(err, 'XBuilderRunnerFrame reconcile error'))
}

/** Brings the game in line with the latest intent, once the project is loaded. */
async function reconcile() {
  // An ongoing reconciliation picks up the latest intent when it finishes its step.
  if (reconciling) return
  reconciling = true
  try {
    let applied: XBuilderRunnerIntent
    do {
      applied = intent.value
      await apply(applied)
    } while (intent.value !== applied)
  } finally {
    reconciling = false
  }
}

async function apply({ playing, restart }: XBuilderRunnerIntent) {
  const r = runner.value
  if (r == null) return
  const restarting = restart !== appliedRestart
  if (playing) appliedRestart = restart
  if (running.value && (!playing || restarting)) {
    stopping = true
    try {
      await r.stop()
    } finally {
      stopping = false
    }
  }
  if (!playing || running.value) return
  exited.value = false
  // Failures are reflected in the runner state, and a stop cancels the run.
  r.run().catch(() => {})
}

watch(runner, () => setIntent(intent.value))

function handleRun() {
  setIntent({ ...intent.value, playing: true })
}

function handleStop() {
  setIntent({ ...intent.value, playing: false })
}

function handleExit() {
  if (!stopping) exited.value = true
}

const bridge =
  props.parentOrigin == null
    ? null
    : connectFrameBridge(window, props.parentOrigin, setIntent, (visible) => (controls.value = visible))
// `state` may be recomputed with an equal value. The element ignores such repeats.
watch(state, (s) => bridge?.postState(s), { immediate: true })
onBeforeUnmount(() => bridge?.dispose())
</script>
