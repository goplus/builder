<template>
  <UICard
    v-radar="{ name: 'editor-preview', desc: 'Preview panel for stage preview and project running' }"
    v-bind="$attrs"
    class="editor-preview relative flex flex-col overflow-hidden"
    :class="{ 'flex-[1_1_0] min-h-0': simpleMode || fillContainer }"
  >
    <UICardHeader v-if="!simpleMode" class="flex-none gap-3">
      <div class="min-w-0 flex-1 truncate text-title">
        {{ $t(headerTitle) }}
      </div>
      <Teleport :to="controlsAnchor" :disabled="controlsAnchor == null">
        <UIButton
          v-if="runnerState === 'initial'"
          v-radar="{ name: 'run-button', desc: 'Click to run the project in debug mode' }"
          type="primary"
          icon="playHollow"
          :loading="handleRun.isLoading.value"
          @click="handleRun.fn"
        >
          {{ $t({ en: 'Run', zh: '运行' }) }}
        </UIButton>
        <template v-else>
          <UIButton
            v-radar="{ name: 'rerun-button', desc: 'Click to rerun the project' }"
            type="primary"
            icon="rotate"
            :shape="compactControls ? 'square' : 'default'"
            :title="$t({ en: 'Rerun', zh: '重新运行' })"
            :disabled="runnerState !== 'running' || handleStop.isLoading.value"
            :loading="handleRerun.isLoading.value && !handleStop.isLoading.value"
            @click="handleRerun.fn"
          >
            <span v-if="!compactControls">{{ $t({ en: 'Rerun', zh: '重新运行' }) }}</span>
          </UIButton>
          <UIButton
            v-radar="{ name: 'stop-button', desc: 'Click to stop the running project' }"
            type="neutral"
            icon="end"
            :shape="compactControls ? 'square' : 'default'"
            :title="$t({ en: 'Stop', zh: '停止' })"
            :loading="handleStop.isLoading.value"
            @click="handleStop.fn"
          >
            <span v-if="!compactControls">{{ $t({ en: 'Stop', zh: '停止' }) }}</span>
          </UIButton>
        </template>
      </Teleport>
      <template v-if="runnerState === 'initial'">
        <UIButton
          v-show="canManageProject"
          v-radar="{ name: 'publish-button', desc: 'Click to publish the project' }"
          type="secondary"
          icon="publish"
          :disabled="!isOnline"
          @click="handlePublishProject"
        >
          {{ $t({ en: 'Publish', zh: '发布' }) }}
        </UIButton>
      </template>
      <template v-else>
        <UITooltip placement="top-end">
          <template #trigger>
            <UIButton
              v-radar="{ name: 'enter-full-screen-button', desc: 'Click to enter full screen for the running project' }"
              type="neutral"
              shape="square"
              icon="enterFullScreen"
              :disabled="handleStop.isLoading.value"
              @click="handleEnterFullscreen"
            ></UIButton>
          </template>
          {{ $t({ en: 'Enter full screen', zh: '进入全屏' }) }}
        </UITooltip>
      </template>
    </UICardHeader>

    <div v-if="editorCtx.state.rulerEnabled" class="flex flex-none items-start bg-grey-100 pt-3 pr-3 pl-3">
      <UITooltip placement="bottom-start">
        <template #trigger>
          <RulerToggle
            v-radar="{ name: 'ruler', desc: 'Toggle the ruler, which measures distance and angle on the stage' }"
            :active="rulerActive"
            :disabled="runnerState !== 'initial'"
            @click="rulerActive = !rulerActive"
          />
        </template>
        {{ $t(rulerTip) }}
      </UITooltip>
    </div>

    <div
      class="min-h-0 flex grow justify-center overflow-hidden p-3"
      :class="{ 'items-center': simpleMode || fillContainer }"
    >
      <div
        ref="stageContainerRef"
        class="stage-viewer-container relative w-full flex items-center justify-center overflow-hidden rounded-sm bg-grey-200"
        :style="simpleMode || fillContainer ? null : { aspectRatio: `${viewportSize.width} / ${viewportSize.height}` }"
        :class="{
          'h-full': simpleMode || fillContainer,
          'stage-viewer-container-running': runnerState !== 'initial'
        }"
      >
        <img
          v-if="focusedBackdropSrc != null"
          :src="focusedBackdropSrc"
          alt=""
          aria-hidden="true"
          class="focused-backdrop pointer-events-none absolute inset-0 h-full w-full bg-white object-cover"
        />
        <StageViewer
          class="stage-viewer"
          :class="{ 'h-full w-full': simpleMode }"
          :style="simpleMode ? null : stageViewerStyle"
          :simple-mode="simpleMode"
          :ruler-active="rulerActive"
        />
        <div
          v-show="fullscreen || runnerState !== 'initial' || runnerHostSticky"
          class="runner-host absolute inset-0 flex items-center justify-center"
          :class="{ 'bg-grey-300': focusedBackdropSrc == null }"
        >
          <ProjectRunnerSurface
            ref="projectRunnerSurfaceRef"
            v-model:fullscreen="fullscreen"
            :style="stageViewerStyle"
            :track-execution-location="simpleMode"
            :project="editorCtx.project"
            :runner-state="runnerState"
            :on-run="handleRun.fn"
            :run-loading="handleRun.isLoading.value"
            :on-rerun="handleRerun.fn"
            :rerun-loading="handleRerun.isLoading.value"
            :on-stop="handleStop.fn"
            :stop-loading="handleStop.isLoading.value"
            :inline-anchor="getStageInlineAnchor"
            @start="handleStart"
            @log="handleLog"
            @execution-locations="handleExecutionLocations"
            @update:fullscreen="handleFullscreenChange"
            @exit="handleExit"
          />
        </div>
      </div>
    </div>
  </UICard>
  <Teleport v-if="simpleMode && controlsAnchor != null" :to="controlsAnchor">
    <button
      v-if="runnerState === 'initial'"
      v-radar="{ name: 'run-button', desc: 'Click to run the project in debug mode' }"
      class="cursor-pointer rounded-[16px] border-0 bg-grey-100 p-1.5 shadow-sm transition-[filter] duration-150 hover:brightness-[1.04] disabled:cursor-not-allowed disabled:opacity-75"
      :disabled="handleRun.isLoading.value"
      type="button"
      @click="handleRun.fn"
    >
      <span
        class="flex h-10 items-center justify-center gap-2 rounded-[12px] bg-turquoise-500 px-6 text-[15px] text-grey-100 font-medium leading-6"
      >
        <UIIcon class="h-5 w-5" :type="handleRun.isLoading.value ? 'loading' : 'playHollow'" />
        {{ $t({ en: 'Run', zh: '运行' }) }}
      </span>
    </button>
    <button
      v-else
      v-radar="{ name: 'stop-button', desc: 'Click to stop the running project' }"
      class="cursor-pointer rounded-[16px] border-0 bg-grey-100 p-1.5 shadow-sm transition-[filter] duration-150 hover:brightness-[1.04] disabled:cursor-not-allowed disabled:opacity-75"
      :disabled="handleStop.isLoading.value"
      type="button"
      @click="handleStop.fn"
    >
      <span
        class="flex h-10 items-center justify-center gap-2 rounded-[12px] bg-red-500 px-6 text-[15px] text-grey-100 font-medium leading-6"
      >
        <UIIcon class="h-5 w-5" :type="handleStop.isLoading.value ? 'loading' : 'end'" />
        {{ $t({ en: 'Stop', zh: '停止' }) }}
      </span>
    </button>
  </Teleport>
</template>

<script lang="ts" setup>
import dayjs from 'dayjs'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { withTimeout } from '@/utils/disposable'
import { useContentSize } from '@/utils/dom'
import { Cancelled, capture, useMessageHandle } from '@/utils/exception'
import { useI18n, type LocaleMessage } from '@/utils/i18n'
import { useRenderableImageUrl } from '@/utils/img-rendering'
import { useNetwork } from '@/utils/network'
import { humanizeListWithLimit, untilNotNull } from '@/utils/utils'
import { useSignedIn } from '@/stores/user'
import { UICard, UICardHeader, UIButton, UIIcon, useConfirmDialog, UITooltip } from '@/components/ui'
import { usePublishProject } from '@/components/project/game'
import ProjectRunnerSurface from '@/components/project/game/runner/ProjectRunnerSurface.vue'
import type { SpxExecutionLocation, SpxLog } from '@/components/project/game/runner/spx-log'
import { useEditorCtx } from '@/components/editor/game/EditorContextProvider.vue'
import {
  useCodeEditor,
  DiagnosticSeverity,
  textDocumentId2CodeFileName,
  getInvalidMonitors
} from '@/components/editor/game/spx-code-editor'
import { RuntimeOutputKind, type RuntimeOutput } from '@/components/editor/game/runtime'
import StageViewer from './stage-viewer/StageViewer.vue'
import RulerToggle from './stage-viewer/ruler/RulerToggle.vue'

const props = withDefaults(
  defineProps<{
    simpleMode?: boolean
    fillContainer?: boolean
    /** Run controls appear beside Format or, in Simple Mode, the docked Copilot. */
    controlsAnchor?: HTMLElement | null
  }>(),
  {
    simpleMode: false,
    fillContainer: false,
    controlsAnchor: null
  }
)

const simpleMode = computed(() => props.simpleMode)

// Code Editor operations may take a long time for some projects and block project execution.
const CODE_EDITOR_OPERATION_TIMEOUT = 3_000 // ms

const editorCtx = useEditorCtx()
const codeEditor = useCodeEditor()
const { isOnline } = useNetwork()
const signedIn = useSignedIn()

const runtime = computed(() => editorCtx.state.runtime)
const runnerState = ref<'initial' | 'loading' | 'running'>('initial')
const rulerActive = ref(false)
const rulerTip = computed(() => {
  if (runnerState.value !== 'initial') return { en: 'Stop the run to measure', zh: '停止运行后才能测量' }
  return rulerActive.value
    ? { en: 'Put the ruler away', zh: '收起尺子' }
    : { en: 'Measure distance and angle', zh: '测量距离和角度' }
})

watch([() => editorCtx.state.rulerEnabled, runnerState], ([enabled, state]) => {
  if (!enabled || state !== 'initial') rulerActive.value = false
})

const projectRunnerSurfaceRef = ref<InstanceType<typeof ProjectRunnerSurface> | null>(null)
const stageContainerRef = ref<HTMLDivElement | null>(null)
const stageContainerSize = useContentSize(stageContainerRef)
const compactControls = computed(() => stageContainerSize.value != null && stageContainerSize.value.width < 336)
const viewportSize = computed(() => editorCtx.project.viewportSize)
// Fill the unused panel area decoratively without extending the interactive game viewport.
const [focusedBackdropSrc] = useRenderableImageUrl(() =>
  props.fillContainer ? editorCtx.project.stage.defaultBackdrop?.img : null
)
const stageViewerStyle = computed(() => {
  const { width, height } = viewportSize.value
  const aspectRatio = `${width} / ${height}`
  const containerSize = stageContainerSize.value
  if (containerSize == null) return { width: '100%', height: 'auto', aspectRatio }
  const viewportRatio = width / height
  const containerRatio = containerSize.width / containerSize.height
  if (viewportRatio >= containerRatio) return { width: '100%', height: 'auto', aspectRatio }
  return { width: 'auto', height: '100%', aspectRatio }
})
const fullscreen = ref(false)
const exitGuard = ref<'idle' | 'manualStopPending'>('idle')
const runnerHostSticky = ref(false)
const lastFilesHash = ref<string | null>(null)
let runnerHostReleaseTimer: number | null = null

watch(
  () => [fullscreen.value, runnerState.value],
  ([isFullscreen, state]) => {
    if (isFullscreen || state !== 'initial') {
      runnerHostSticky.value = false
      if (runnerHostReleaseTimer != null) {
        window.clearTimeout(runnerHostReleaseTimer)
        runnerHostReleaseTimer = null
      }
    }
  }
)

const headerTitle = computed(() => {
  if (runnerState.value === 'loading') return { en: 'Loading', zh: '加载中' } satisfies LocaleMessage
  if (runnerState.value === 'running') return { en: 'Running', zh: '运行中' } satisfies LocaleMessage
  return { en: 'Preview', zh: '预览' } satisfies LocaleMessage
})

const i18n = useI18n()
const confirm = useConfirmDialog()

const lastPanicOutput = ref<RuntimeOutput | null>(null)

function keepRunnerHostVisibleForOverlay() {
  runnerHostSticky.value = true
  if (runnerHostReleaseTimer != null) window.clearTimeout(runnerHostReleaseTimer)
  runnerHostReleaseTimer = window.setTimeout(() => {
    runnerHostSticky.value = false
    runnerHostReleaseTimer = null
  }, 450)
}

function handleStart() {
  runtime.value.emit('didStart')
}

function handleLog(log: SpxLog) {
  const { file, line } = log
  const column = log.level === 'ERROR' ? log.column : 1
  runtime.value.addOutput({
    kind: log.level === 'ERROR' ? RuntimeOutputKind.Error : RuntimeOutputKind.Log,
    time: dayjs(log.time).valueOf(),
    message: log.level === 'ERROR' ? log.error : log.msg,
    source: {
      textDocument: { uri: `file:///${file}` },
      range: {
        start: { line, column },
        end: { line, column }
      }
    }
  })
}

function handleExecutionLocations(locations: readonly SpxExecutionLocation[]) {
  runtime.value.setLocations(locations.map(({ file, line }) => ({ textDocument: { uri: `file:///${file}` }, line })))
}

function handleExit(code: number) {
  runtime.value.setLocations([])
  runtime.value.emit('didExit', code)
  if (exitGuard.value === 'manualStopPending') {
    exitGuard.value = 'idle'
    return
  }
  exitGuard.value = 'idle'
  lastPanicOutput.value = null
  const shouldRestore = restoreDebugRuntime()
  runnerState.value = shouldRestore ? 'running' : 'loading'
}

const runAnywayText = { en: 'Run anyway', zh: '仍要运行' }

async function checkAndNotifyCodeError() {
  const r = await withTimeout(CODE_EDITOR_OPERATION_TIMEOUT, (signal) => codeEditor.diagnosticWorkspace(signal))
  const codeFilesWithError: LocaleMessage[] = []
  for (const item of r.items) {
    if (!item.diagnostics.some((d) => d.severity === DiagnosticSeverity.Error)) continue
    codeFilesWithError.push(textDocumentId2CodeFileName(item.textDocument))
  }
  if (codeFilesWithError.length === 0) return
  const codeFileNamesWithError = humanizeListWithLimit(codeFilesWithError)
  await confirm({
    title: i18n.t({ en: 'Code errors', zh: '代码中存在错误' }),
    content: i18n.t({
      en: `The project may not run correctly. Check the code in ${codeFileNamesWithError.en} first.`,
      zh: `项目可能无法正常运行。建议先检查相关文件：${codeFileNamesWithError.zh}。`
    }),
    confirmText: i18n.t(runAnywayText)
  })
}

async function checkAndNotifyMonitorError() {
  const { sprites, stage } = editorCtx.project
  const monitors = stage.widgets.filter((w) => w.type === 'monitor')
  const spriteNames = new Set(sprites.map((s) => s.name))
  const invalidMonitors = await withTimeout(CODE_EDITOR_OPERATION_TIMEOUT, (signal) =>
    getInvalidMonitors(monitors, spriteNames, (target, signal) => codeEditor.getProperties(target, { signal }), signal)
  )
  if (invalidMonitors.length === 0) return
  const monitorNames = humanizeListWithLimit(invalidMonitors.map((m) => ({ en: m.name, zh: m.name })))
  await confirm({
    title: i18n.t({ en: 'Invalid monitor configuration', zh: '监视器配置无效' }),
    content: i18n.t({
      en:
        invalidMonitors.length === 1
          ? `The monitor ${monitorNames.en} won’t display values correctly when you run the project. Check its Target and Value settings.`
          : `These monitors won’t display values correctly when you run the project: ${monitorNames.en}. Check their Target and Value settings.`,
      zh: `以下监视器在运行时无法正常显示：${monitorNames.zh}。请检查“对象”和“值”设置。`
    }),
    confirmText: i18n.t(runAnywayText)
  })
}

async function checkAndNotifyPreRunErrors() {
  await checkAndNotifyCodeError()
  await checkAndNotifyMonitorError()
}

async function executeRun(action: 'run' | 'rerun') {
  exitGuard.value = 'idle'
  runnerState.value = 'loading'
  lastPanicOutput.value = null
  await nextTick()
  const surface = await untilNotNull(projectRunnerSurfaceRef)
  runtime.value.clearOutputs()
  runtime.value.setRunning({ mode: 'debug', initializing: true })
  try {
    const filesHash = action === 'run' ? await surface.run() : await surface.rerun()
    runnerState.value = 'running'
    lastFilesHash.value = filesHash
    runtime.value.setRunning({ mode: 'debug', initializing: false }, filesHash)
  } catch (error) {
    runnerState.value = 'running'
    runtime.value.setRunning({ mode: 'debug', initializing: false, initializingError: error })
    throw error
  }
}

const canManageProject = computed(() => {
  if (editorCtx.project == null) return false
  const signedInUsername = signedIn.username
  if (signedInUsername == null) return false
  if (editorCtx.project.owner !== signedInUsername) return false
  return true
})
const publishProject = usePublishProject()
const handlePublishProject = useMessageHandle(
  () => publishProject(editorCtx.project, editorCtx.state.editing, editorCtx.state.genState),
  {
    en: 'Failed to publish project',
    zh: '发布项目失败'
  }
).fn

const handleRun = useMessageHandle(
  async () => {
    await checkAndNotifyPreRunErrors().catch((error) => {
      // Cancellation means the user declined to run; other check failures should not block project execution.
      if (error instanceof Cancelled) throw error
      capture(error, 'Failed to check project before running')
    })
    await executeRun('run')
  },
  { en: 'Failed to run project', zh: '运行项目失败' }
)

const handleRerun = useMessageHandle(
  async () => {
    await executeRun('rerun')
  },
  { en: 'Failed to rerun project', zh: '重新运行项目失败' }
)

const handleStop = useMessageHandle(
  async () => {
    const surface = projectRunnerSurfaceRef.value
    if (surface == null) return
    exitGuard.value = 'manualStopPending'
    try {
      await surface.stop()
      lastPanicOutput.value = null
      runnerState.value = 'initial'
      runtime.value.setRunning({ mode: 'none' })
    } catch (error) {
      exitGuard.value = 'idle'
      throw error
    }
  },
  { en: 'Failed to stop project', zh: '停止项目失败' }
)

function restoreDebugRuntime() {
  const filesHash = lastFilesHash.value ?? runtime.value.filesHash
  if (runnerState.value === 'loading' || filesHash == null) {
    runtime.value.setRunning({
      mode: 'debug',
      initializing: true
    })
    return false
  }
  runtime.value.setRunning({ mode: 'debug', initializing: false }, filesHash)
  return true
}

function handleFullscreenChange(value: boolean) {
  fullscreen.value = value
  if (value) {
    if (runnerState.value !== 'initial') {
      runtime.value.setRunning({
        mode: 'debug',
        initializing: runnerState.value !== 'running'
      })
    }
    return
  }
  if (runnerState.value === 'initial') {
    keepRunnerHostVisibleForOverlay()
    runtime.value.setRunning({ mode: 'none' })
  } else {
    restoreDebugRuntime()
  }
}

function handleEnterFullscreen() {
  if (runnerState.value === 'initial') return
  handleFullscreenChange(true)
}

onBeforeUnmount(() => {
  if (runnerHostReleaseTimer != null) {
    window.clearTimeout(runnerHostReleaseTimer)
    runnerHostReleaseTimer = null
  }
})

function getStageInlineAnchor() {
  return stageContainerRef.value
}
</script>

<style scoped>
.stage-viewer-container-running .stage-viewer {
  filter: blur(4px);
  pointer-events: none;
  user-select: none;
}
</style>
