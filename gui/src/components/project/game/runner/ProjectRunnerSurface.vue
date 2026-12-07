<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { untilNotNull } from '@/utils/utils'
import { useContentSize } from '@/utils/dom'
import { useMessageHandle } from '@/utils/exception'
import { GameProject } from '@/models/game/project'
import { UIButton, UITooltip, providePopupContainer } from '@/components/ui'
import ProjectRunner from './ProjectRunner.vue'
import { getFullscreenToolbarOrientation } from './fullscreen-toolbar'
import type { SpxExecutionLocation, SpxLog } from './spx-log'

type RunnerState = 'initial' | 'loading' | 'running'

const props = withDefaults(
  defineProps<{
    project: GameProject
    trackExecutionLocation?: boolean
    fullscreen?: boolean
    onRun?: () => void | Promise<void>
    runLoading?: boolean
    onRerun?: () => void | Promise<void>
    rerunLoading?: boolean
    onStop?: () => void | Promise<void>
    stopLoading?: boolean
    runnerState?: RunnerState
  }>(),
  {
    fullscreen: false,
    onRun: undefined,
    runLoading: false,
    onRerun: undefined,
    rerunLoading: false,
    onStop: undefined,
    stopLoading: false,
    runnerState: 'running' as RunnerState
  }
)

const emit = defineEmits<{
  'update:fullscreen': [value: boolean]
  start: []
  exit: [code: number]
  log: [log: SpxLog]
  executionLocations: [locations: readonly SpxExecutionLocation[]]
}>()

const runnerRef = ref<InstanceType<typeof ProjectRunner>>()
const rootRef = ref<HTMLDivElement>()
const wrapperRef = ref<HTMLDivElement>()
const toolbarRef = ref<HTMLDivElement | null>(null)
const toolbarMetricsRef = ref<HTMLDivElement | null>(null)
const overlayActive = ref(false)
const viewportSize = useContentSize(() => wrapperRef.value ?? null)
const toolbarSize = useContentSize(toolbarMetricsRef)
providePopupContainer(rootRef)

let fullscreenOpener: HTMLElement | null = null
let fullscreenOpenerParent: HTMLElement | null = null
let focusToolbarOnOpen = false
let fullscreenPending = false
let disposed = false
let fullscreenChangeToken = 0

const toolbarOrientation = computed(() => {
  const viewport = viewportSize.value
  const size = toolbarSize.value
  if (viewport == null || size == null) return null
  return getFullscreenToolbarOrientation(viewport, runnerAspectRatio.value, { right: size.width, top: size.height })
})
function focusToolbar(edge: 'first' | 'last') {
  const buttons = toolbarRef.value?.querySelectorAll<HTMLButtonElement>('.header button:not(:disabled)')
  const target = buttons?.[edge === 'first' ? 0 : buttons.length - 1] ?? wrapperRef.value
  target?.focus({ preventScroll: true })
}

async function handleFullscreenChange() {
  const root = rootRef.value
  if (root == null || disposed) return
  const doc = root.ownerDocument
  const active = doc.fullscreenElement != null && root.contains(doc.fullscreenElement)
  if (active === overlayActive.value) return
  const token = ++fullscreenChangeToken
  overlayActive.value = active
  emit('update:fullscreen', active)
  // Wait for the fullscreen controls to mount or unmount before moving focus.
  await nextTick()
  if (disposed || token !== fullscreenChangeToken) return

  const focused = doc.activeElement
  const wrapper = wrapperRef.value
  if (active) {
    if (focused != null && focused !== root && focused !== wrapper && root.contains(focused)) return
    wrapper?.focus({ preventScroll: true })
    if (focusToolbarOnOpen) focusToolbar('first')
    return
  }

  if (focused === doc.body || focused == null || root.contains(focused)) {
    const opener = fullscreenOpener
    const replacement =
      opener != null && !opener.isConnected
        ? fullscreenOpenerParent?.querySelector<HTMLButtonElement>('button:not(:disabled)')
        : null
    const target =
      opener?.isConnected && !opener.matches(':disabled')
        ? opener
        : replacement ?? root.querySelector<HTMLButtonElement>('.runner-area button:not(:disabled)') ?? wrapper
    target?.focus({ preventScroll: true })
  }
  fullscreenOpener = null
  fullscreenOpenerParent = null
}

onMounted(() => rootRef.value?.ownerDocument.addEventListener('fullscreenchange', handleFullscreenChange))
onBeforeUnmount(() => {
  disposed = true
  rootRef.value?.ownerDocument.removeEventListener('fullscreenchange', handleFullscreenChange)
  if (overlayActive.value) emit('update:fullscreen', false)
})

const { fn: enterFullscreen } = useMessageHandle(
  async (event: MouseEvent) => {
    const root = rootRef.value
    if (root == null || fullscreenPending || overlayActive.value) return
    fullscreenOpener = event.currentTarget instanceof HTMLElement ? event.currentTarget : null
    fullscreenOpenerParent = fullscreenOpener?.parentElement ?? null
    focusToolbarOnOpen = event.detail === 0
    fullscreenPending = true
    try {
      // Request within the click handler to retain the browser's user activation.
      await root.requestFullscreen({ navigationUI: 'hide' })
    } catch (error) {
      fullscreenOpener = null
      fullscreenOpenerParent = null
      if (!disposed) throw error
    } finally {
      fullscreenPending = false
    }
  },
  { en: 'Failed to enter full screen', zh: '进入全屏失败' }
)

const { fn: closeFullscreen } = useMessageHandle(
  async () => {
    const root = rootRef.value
    if (
      root != null &&
      root.ownerDocument.fullscreenElement != null &&
      root.contains(root.ownerDocument.fullscreenElement)
    ) {
      await root.ownerDocument.exitFullscreen()
    }
  },
  { en: 'Failed to exit full screen', zh: '退出全屏失败' }
)

watch(
  () => props.fullscreen,
  (value) => {
    if (!value && overlayActive.value) void closeFullscreen()
  }
)

const runnerState = computed<RunnerState>(() => props.runnerState ?? 'running')
const runnerAspectRatio = computed(() => {
  const { width, height } = props.project.viewportSize
  return width / height
})

const handleInternalRun = useMessageHandle(() => runnerRef.value?.run(), {
  en: 'Failed to run project',
  zh: '运行项目失败'
})

const handleInternalRerun = useMessageHandle(() => runnerRef.value?.rerun(), {
  en: 'Failed to rerun project',
  zh: '重新运行项目失败'
})

const handleInternalStop = useMessageHandle(() => runnerRef.value?.stop(), {
  en: 'Failed to stop project',
  zh: '停止项目失败'
})

const runHandler = computed(() => props.onRun ?? handleInternalRun.fn)
const runButtonLoading = computed(() => (props.onRun != null ? props.runLoading : handleInternalRun.isLoading.value))

const rerunHandler = computed(() => props.onRerun ?? handleInternalRerun.fn)
const rerunButtonLoading = computed(() =>
  props.onRerun != null ? props.rerunLoading : handleInternalRerun.isLoading.value
)

const stopHandler = computed(() => props.onStop ?? handleInternalStop.fn)
const stopButtonLoading = computed(() =>
  props.onStop != null ? props.stopLoading : handleInternalStop.isLoading.value
)

function handleRunClick() {
  const fn = runHandler.value
  if (fn == null) return
  return fn()
}

function handleRerunClick() {
  const fn = rerunHandler.value
  if (fn == null) return
  return fn()
}

function handleStopClick() {
  const fn = stopHandler.value
  if (fn == null) return
  return fn()
}

defineExpose({
  enterFullscreen,
  async run() {
    const runner = await untilNotNull(runnerRef)
    return runner.run()
  },
  async stop() {
    const runner = runnerRef.value
    if (runner == null) throw new Error('Runner is not available')
    return runner.stop()
  },
  async rerun() {
    const runner = runnerRef.value
    if (runner == null) throw new Error('Runner is not available')
    return runner.rerun()
  }
})
</script>

<template>
  <div
    ref="rootRef"
    v-radar="{
      name: 'project-runner-surface',
      label: project.displayName,
      desc: 'Container hosting project runner'
    }"
    class="project-runner-surface"
    v-bind="overlayActive ? { role: 'dialog', 'aria-modal': 'true' } : {}"
    :class="{ fullscreen: overlayActive }"
  >
    <!-- Keep Tab navigation inside fullscreen while letting the game handle its own keys. -->
    <span v-if="overlayActive" class="sr-only" tabindex="0" @focus="focusToolbar('last')"></span>
    <div
      ref="wrapperRef"
      class="runner-wrapper"
      tabindex="-1"
      :class="{ fullscreen: overlayActive }"
      :style="{ '--runner-aspect-ratio': runnerAspectRatio }"
    >
      <div v-if="overlayActive" ref="toolbarRef" class="toolbar-zone" :class="toolbarOrientation ?? 'right'">
        <div class="header rounded-full">
          <div class="toolbar-title truncate text-center">
            {{ project.displayName }}
          </div>
          <div class="toolbar-actions flex gap-md whitespace-nowrap">
            <UITooltip v-if="runnerState === 'initial'">
              <template #trigger>
                <UIButton
                  v-radar="{
                    name: 'run-button',
                    label: $t({ en: 'Run', zh: '运行' }),
                    desc: 'Click to run the project in overlay'
                  }"
                  type="neutral"
                  size="medium"
                  icon="playHollow"
                  class="toolbar-action fullscreen-compact-action rounded-full"
                  :loading="runButtonLoading"
                  @click="handleRunClick"
                >
                  <span class="fullscreen-action-text">{{ $t({ en: 'Run', zh: '运行' }) }}</span>
                </UIButton>
              </template>
              {{ $t({ en: 'Run', zh: '运行' }) }}
            </UITooltip>
            <UITooltip v-else>
              <template #trigger>
                <UIButton
                  v-radar="{
                    name: 'rerun-button',
                    label: $t({ en: 'Rerun', zh: '重新运行' }),
                    desc: 'Click to rerun the project in overlay'
                  }"
                  type="neutral"
                  size="medium"
                  class="toolbar-action fullscreen-compact-action rounded-full"
                  icon="rotate"
                  :disabled="runnerState !== 'running' || stopButtonLoading"
                  :loading="rerunButtonLoading && !stopButtonLoading"
                  @click="handleRerunClick"
                >
                  <span class="fullscreen-action-text">{{ $t({ en: 'Rerun', zh: '重新运行' }) }}</span>
                </UIButton>
              </template>
              {{ $t({ en: 'Rerun', zh: '重新运行' }) }}
            </UITooltip>
            <UITooltip v-if="runnerState !== 'initial'">
              <template #trigger>
                <UIButton
                  v-radar="{
                    name: 'stop-button',
                    label: $t({ en: 'Stop', zh: '停止' }),
                    desc: 'Click to stop the project'
                  }"
                  class="toolbar-action fullscreen-compact-action rounded-full"
                  type="neutral"
                  size="medium"
                  icon="end"
                  :loading="stopButtonLoading"
                  @click="handleStopClick"
                >
                  <span class="fullscreen-action-text">{{ $t({ en: 'Stop', zh: '停止' }) }}</span>
                </UIButton>
              </template>
              {{ $t({ en: 'Stop', zh: '停止' }) }}
            </UITooltip>
            <UITooltip>
              <template #trigger>
                <UIButton
                  v-radar="{
                    name: 'exit-full-screen-button',
                    label: $t({ en: 'Exit full screen', zh: '退出全屏' }),
                    desc: 'Click to exit full screen'
                  }"
                  type="neutral"
                  size="medium"
                  shape="square"
                  icon="exitFullScreen"
                  class="toolbar-action fullscreen-exit rounded-full"
                  @click="closeFullscreen"
                ></UIButton>
              </template>
              {{ $t({ en: 'Exit full screen', zh: '退出全屏' }) }}
            </UITooltip>
          </div>
        </div>
      </div>
      <div ref="toolbarMetricsRef" class="toolbar-metrics" aria-hidden="true"></div>
      <div class="runner-area">
        <ProjectRunner
          ref="runnerRef"
          :track-execution-location="props.trackExecutionLocation"
          class="runner"
          :project="project"
          @start="emit('start')"
          @log="emit('log', $event)"
          @execution-locations="emit('executionLocations', $event)"
          @exit="emit('exit', $event)"
        />
        <slot name="inline-overlay" />
      </div>
      <span v-if="overlayActive" class="sr-only" tabindex="0" @focus="focusToolbar('first')"></span>
    </div>
  </div>
</template>

<style scoped>
.project-runner-surface,
.runner-wrapper,
.runner-area {
  position: relative;
  width: 100%;
  height: 100%;
}

.runner-wrapper {
  --toolbar-border-width: 1px;
  --toolbar-width: var(--ui-line-height-lg);
  --toolbar-height: var(--toolbar-width);
  --toolbar-inset: var(--ui-spacing-lg);
}

.project-runner-surface:fullscreen,
.runner-wrapper.fullscreen {
  background-color: var(--ui-color-grey-300);
}

.runner-wrapper.fullscreen {
  position: fixed;
  z-index: 100;
  inset: 0;
  container-type: size;
}

.toolbar-metrics {
  position: absolute;
  width: calc(var(--toolbar-width) + 2 * var(--toolbar-inset));
  height: calc(var(--toolbar-height) + 2 * var(--toolbar-inset));
  visibility: hidden;
  pointer-events: none;
}

.toolbar-zone {
  position: absolute;
  z-index: 3;
  pointer-events: none;
}

.toolbar-zone.right {
  top: 50%;
  right: var(--toolbar-inset);
  width: var(--toolbar-width);
  translate: 0 -50%;
}

.toolbar-zone.top {
  top: var(--toolbar-inset);
  left: var(--toolbar-inset);
  right: var(--toolbar-inset);
  height: var(--toolbar-height);
}

.header {
  position: relative;
  z-index: 2;
  display: flex;
  gap: var(--ui-spacing-md);
  padding: calc(var(--ui-spacing-sm) - var(--toolbar-border-width));
  border: var(--toolbar-border-width) solid var(--ui-color-grey-400);
  box-shadow: var(--ui-box-shadow-control);
  color: var(--ui-color-title);
  background-color: var(--ui-color-grey-100);
  pointer-events: auto;
}

.right .header {
  flex-direction: column;
  width: var(--toolbar-width);
  max-height: calc(100cqh - 2 * var(--toolbar-inset));
  overflow-y: auto;
}

.right .toolbar-actions {
  flex-direction: column;
}

.right .toolbar-actions :deep(button) {
  width: 100%;
  padding-inline: 0;
}

.right .toolbar-title,
.right .fullscreen-action-text {
  display: none;
}

.top .header {
  align-items: center;
  width: fit-content;
  max-width: 100%;
  height: var(--toolbar-height);
  margin-inline: auto;
}

.top .toolbar-title {
  flex: 1;
  min-width: 0;
  max-width: 24ch;
}

.toolbar-title {
  font-size: var(--ui-font-size-base);
}

.toolbar-action {
  position: relative;
  background-color: transparent;
  border-color: transparent;
}

.toolbar-action:enabled:hover,
.toolbar-action:focus-visible {
  background-color: var(--ui-button-hover-bg-color);
}

.toolbar-action:enabled:active {
  background-color: var(--ui-button-active-bg-color);
}

.toolbar-action:focus-visible {
  border-color: var(--ui-button-focus-border-color);
}

.toolbar-actions .toolbar-action + .toolbar-action::before {
  content: '';
  position: absolute;
  background-color: var(--ui-color-grey-400);
  pointer-events: none;
}

.right .toolbar-actions .toolbar-action + .toolbar-action::before {
  top: calc(-1 * (var(--ui-spacing-sm) + var(--toolbar-border-width)));
  left: 50%;
  width: var(--ui-spacing-xl);
  height: var(--toolbar-border-width);
  translate: -50% 0;
}

.top .toolbar-actions .toolbar-action + .toolbar-action::before {
  top: 50%;
  left: calc(-1 * (var(--ui-spacing-sm) + var(--toolbar-border-width)));
  width: var(--toolbar-border-width);
  height: var(--ui-spacing-xl);
  translate: 0 -50%;
}

@container (max-width: 440px) {
  .top .fullscreen-compact-action {
    width: var(--ui-line-height-md);
    padding-inline: 0;
    justify-content: center;
  }

  .top .fullscreen-action-text,
  .top .toolbar-title {
    display: none;
  }

  .top .toolbar-actions {
    margin-left: auto;
  }
}

.runner-area .runner {
  width: 100%;
  height: 100%;
  border-radius: var(--ui-border-radius-md);
  overflow: hidden;
}

.project-runner-surface.fullscreen .runner-area {
  display: flex;
  align-items: center;
  justify-content: center;
  container-type: size;
}

.project-runner-surface.fullscreen .runner {
  width: min(100cqw, 100cqh * var(--runner-aspect-ratio));
  height: auto;
  aspect-ratio: var(--runner-aspect-ratio);
}
</style>
