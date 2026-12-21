<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useMessageHandle } from '@/utils/exception'
import { useFullscreenElement } from '@/utils/fullscreen'
import { untilNotNull } from '@/utils/utils'
import { GameProject } from '@/models/game/project'
import { UIButton, UITooltip } from '@/components/ui'
import ProjectRunner from './ProjectRunner.vue'
import type { SpxExecutionLocation, SpxLog } from './spx-log'

type RunnerState = 'initial' | 'loading' | 'running'

const props = withDefaults(
  defineProps<{
    project: GameProject
    trackExecutionLocation?: boolean
    onRun?: () => void | Promise<void>
    runLoading?: boolean
    onRerun?: () => void | Promise<void>
    rerunLoading?: boolean
    onStop?: () => void | Promise<void>
    stopLoading?: boolean
    runnerState?: RunnerState
  }>(),
  {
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
const toolbarRef = ref<HTMLDivElement>()

const fullscreenElement = useFullscreenElement()
const fullscreen = computed(() => fullscreenElement.value != null && fullscreenElement.value === rootRef.value)
let opener: HTMLElement | null = null
let keyboardEntry = false

// Request directly from the button click while the browser still grants user activation.
const { fn: enterFullscreen } = useMessageHandle(
  async (event: MouseEvent) => {
    const root = rootRef.value
    if (root == null || fullscreen.value) return
    opener = event.currentTarget instanceof HTMLElement ? event.currentTarget : null
    keyboardEntry = event.detail === 0
    await root.requestFullscreen({ navigationUI: 'hide' })
  },
  { en: 'Failed to enter full screen', zh: '进入全屏失败' }
)

const { fn: exitFullscreen } = useMessageHandle(
  async () => {
    if (document.fullscreenElement === rootRef.value) await document.exitFullscreen()
  },
  { en: 'Failed to exit full screen', zh: '退出全屏失败' }
)

function focusToolbar(last = false) {
  const buttons = toolbarRef.value?.querySelectorAll<HTMLButtonElement>('button:not([disabled])')
  if (buttons != null && buttons.length > 0) buttons[last ? buttons.length - 1 : 0].focus()
}

watch(fullscreen, async (active) => {
  const root = rootRef.value
  if (root == null) return
  emit('update:fullscreen', active)
  await nextTick()
  if (active) {
    if (keyboardEntry) focusToolbar()
    else if (!root.contains(document.activeElement)) {
      const game = props.runnerState === 'running' ? root.querySelector('iframe') : null
      const target = game ?? root
      target.focus({ preventScroll: true })
    }
  } else {
    if (document.activeElement === document.body || root.contains(document.activeElement)) {
      opener?.focus({ preventScroll: true })
    }
    opener = null
  }
})

const runnerState = computed<RunnerState>(() => props.runnerState ?? 'running')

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
    v-radar="{ name: 'project-runner-surface', label: project.displayName, desc: 'Container hosting project runner' }"
    class="project-runner-surface relative h-full w-full"
    :class="{ fullscreen }"
    :role="fullscreen ? 'dialog' : undefined"
    :aria-modal="fullscreen || undefined"
    tabindex="-1"
  >
    <span v-if="fullscreen" class="sr-only" tabindex="0" @focus="focusToolbar(true)"></span>
    <div
      v-if="fullscreen"
      ref="toolbarRef"
      class="toolbar absolute right-lg top-1/2 z-3 flex -translate-y-1/2 flex-col gap-md overflow-y-auto rounded-full border border-grey-400 bg-grey-100 p-[3px] shadow-control"
    >
      <UITooltip v-if="runnerState === 'initial'" placement="left">
        <template #trigger>
          <UIButton
            v-radar="{ name: 'run-button', label: $t({ en: 'Run', zh: '运行' }), desc: 'Click to run' }"
            type="neutral"
            shape="circle"
            icon="playHollow"
            :loading="runButtonLoading"
            @click="runHandler"
          />
        </template>
        {{ $t({ en: 'Run', zh: '运行' }) }}
      </UITooltip>
      <UITooltip v-else placement="left">
        <template #trigger>
          <UIButton
            v-radar="{ name: 'rerun-button', label: $t({ en: 'Rerun', zh: '重新运行' }), desc: 'Click to rerun' }"
            type="neutral"
            shape="circle"
            icon="rotate"
            :disabled="runnerState !== 'running' || stopButtonLoading"
            :loading="rerunButtonLoading && !stopButtonLoading"
            @click="rerunHandler"
          />
        </template>
        {{ $t({ en: 'Rerun', zh: '重新运行' }) }}
      </UITooltip>
      <UITooltip v-if="runnerState !== 'initial'" placement="left">
        <template #trigger>
          <UIButton
            v-radar="{ name: 'stop-button', label: $t({ en: 'Stop', zh: '停止' }), desc: 'Click to stop' }"
            type="neutral"
            shape="circle"
            icon="end"
            :loading="stopButtonLoading"
            @click="stopHandler"
          />
        </template>
        {{ $t({ en: 'Stop', zh: '停止' }) }}
      </UITooltip>
      <UITooltip placement="left">
        <template #trigger>
          <UIButton
            v-radar="{
              name: 'exit-full-screen-button',
              label: $t({ en: 'Exit full screen', zh: '退出全屏' }),
              desc: 'Click to exit full screen'
            }"
            type="neutral"
            shape="circle"
            icon="exitFullScreen"
            @click="exitFullscreen"
          />
        </template>
        {{ $t({ en: 'Exit full screen', zh: '退出全屏' }) }}
      </UITooltip>
    </div>
    <div class="runner-area relative h-full w-full">
      <ProjectRunner
        ref="runnerRef"
        :track-execution-location="props.trackExecutionLocation"
        class="runner h-full w-full overflow-hidden"
        :class="{ 'rounded-md': !fullscreen }"
        :project="project"
        @start="emit('start')"
        @log="emit('log', $event)"
        @execution-locations="emit('executionLocations', $event)"
        @exit="emit('exit', $event)"
      />
      <slot name="inline-overlay" />
    </div>
    <span v-if="fullscreen" class="sr-only" tabindex="0" @focus="focusToolbar()"></span>
  </div>
</template>

<style scoped>
.toolbar {
  max-height: calc(100% - 2 * var(--ui-spacing-lg));
}

.toolbar :deep(button) {
  position: relative;
  flex: none;
  width: var(--ui-line-height-md);
  border-color: transparent;
  background-color: transparent;
}

.toolbar :deep(button:enabled:hover),
.toolbar :deep(button:focus-visible) {
  background-color: var(--ui-button-hover-bg-color);
}

.toolbar :deep(button:enabled:active) {
  background-color: var(--ui-button-active-bg-color);
}

.toolbar :deep(button:focus-visible) {
  border-color: var(--ui-button-focus-border-color);
}

.toolbar :deep(button + button)::before {
  content: '';
  position: absolute;
  top: calc(-1 * (var(--ui-spacing-sm) + 1px));
  left: 50%;
  translate: -50% 0;
  width: var(--ui-spacing-xl);
  height: 1px;
  background-color: var(--ui-color-grey-400);
}
</style>
