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

const fullscreenElement = useFullscreenElement()
const fullscreen = computed(() => fullscreenElement.value != null && fullscreenElement.value === rootRef.value)

// Request directly from the button click while the browser still grants user activation.
const { fn: enterFullscreen } = useMessageHandle(
  async () => {
    const root = rootRef.value
    if (root == null || fullscreen.value) return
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

watch(fullscreen, async (active) => {
  emit('update:fullscreen', active)
  if (!active) return
  // Wait for the editor to show the preview before focusing the game.
  await nextTick()
  const runner = runnerRef.value
  if (runner?.state.type === 'running') runner.focus()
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

const toolbarButtonClass = 'toolbar-button bg-transparent focus-visible:bg-(--ui-button-hover-bg-color)'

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
      attrs: { name: project.displayName },
      desc: 'Container hosting project runner'
    }"
    class="project-runner-surface relative h-full w-full"
    :class="{ fullscreen }"
  >
    <div
      v-if="fullscreen"
      class="absolute right-lg top-1/2 z-3 flex -translate-y-1/2 flex-col items-center rounded-full border border-grey-400 bg-grey-100 p-[3px] shadow-control"
    >
      <UITooltip v-if="runnerState === 'initial'" placement="left">
        <template #trigger>
          <UIButton
            v-radar="{ name: 'run-button', label: $t({ en: 'Run', zh: '运行' }), desc: 'Click to run' }"
            type="neutral"
            shape="circle"
            :class="toolbarButtonClass"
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
            :class="toolbarButtonClass"
            icon="rotate"
            :disabled="runnerState !== 'running' || stopButtonLoading"
            :loading="rerunButtonLoading && !stopButtonLoading"
            @click="rerunHandler"
          />
        </template>
        {{ $t({ en: 'Rerun', zh: '重新运行' }) }}
      </UITooltip>
      <template v-if="runnerState !== 'initial'">
        <div class="mt-sm mb-[3px] h-px w-4 bg-grey-400"></div>
        <UITooltip placement="left">
          <template #trigger>
            <UIButton
              v-radar="{ name: 'stop-button', label: $t({ en: 'Stop', zh: '停止' }), desc: 'Click to stop' }"
              type="neutral"
              shape="circle"
              :class="toolbarButtonClass"
              icon="end"
              :loading="stopButtonLoading"
              @click="stopHandler"
            />
          </template>
          {{ $t({ en: 'Stop', zh: '停止' }) }}
        </UITooltip>
      </template>
      <div class="mt-sm mb-[3px] h-px w-4 bg-grey-400"></div>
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
            :class="toolbarButtonClass"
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
  </div>
</template>

<style scoped>
.toolbar-button {
  border-color: transparent;
}

.toolbar-button:focus-visible {
  border-color: var(--ui-button-focus-border-color);
}
</style>
