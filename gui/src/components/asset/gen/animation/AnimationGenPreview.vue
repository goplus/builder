<script lang="ts" setup>
import { computed, ref, watch } from 'vue'
import { useMessageHandle } from '@/utils/exception'
import type { AnimationGen, FramesConfig } from '@/models/game/gen/animation-gen'
import { UIButton, UIError } from '@/components/ui'
import { useGameEditorContext } from '@/components/editor/game/EditorContextProvider.vue'
import AnimationDetail from '@/components/editor/game/sprite/AnimationDetail.vue'
import { useRenameAnimationGen } from '../..'
import { humanizeTimeLeft } from '../common/time-left'
import GenLoading from '../common/GenLoading.vue'
import GenPreview from '../common/GenPreview.vue'
import PreviewWithCheckerboardBg from '../common/PreviewWithCheckerboardBg.vue'
import GenStateFailed from '../common/GenStateFailed.vue'
import AnimationVideoPreview from './AnimationVideoPreview.vue'

const props = defineProps<{
  gen: AnimationGen
}>()

const editorCtx = useGameEditorContext()
const generateState = computed(() => editorCtx.state.genState.getGenerateState(props.gen))
const finishState = computed(() => editorCtx.state.genState.getFinishState(props.gen))
const video = computed(() => editorCtx.state.genState.getMedia(props.gen))

const renameAnimation = useRenameAnimationGen()
const handleRenameAnimation = useMessageHandle(() => renameAnimation(props.gen), {
  en: 'Failed to rename animation',
  zh: '重命名动画失败'
}).fn

const defaultFramesConfig = ref<FramesConfig | null>(null)
const effectiveFramesConfig = computed(() => props.gen.framesConfig ?? defaultFramesConfig.value)

const canSaveAnimation = computed(() => {
  return video.value != null && effectiveFramesConfig.value != null && props.gen.result == null
})

const savingAnimation = computed(() => finishState.value.status === 'running')

async function handleSaveAnimation() {
  await editorCtx.state.genState.finish(props.gen, { framesConfig: effectiveFramesConfig.value })
}

function handleSaveErrorBack() {
  editorCtx.state.genState.resetFinishState(props.gen)
}

// Use a computed key to isolate playback/trim state across generation and version switches.
const videoPreviewKey = computed(() => {
  const gen = props.gen
  return `${gen.id}:${gen.currentTaskId ?? ''}`
})
const videoReady = ref(false)
watch(video, () => {
  videoReady.value = false
  defaultFramesConfig.value = null
})
</script>

<template>
  <GenPreview v-if="gen.result == null" class="absolute inset-0" :name="gen.name" @rename="handleRenameAnimation">
    <template v-if="canSaveAnimation" #ops>
      <UIButton type="green" :loading="savingAnimation" @click="handleSaveAnimation">{{
        $t({ en: 'Save animation', zh: '保存动画' })
      }}</UIButton>
    </template>
    <GenStateFailed v-if="generateState.status === 'failed'" :state-failed="generateState" />
    <PreviewWithCheckerboardBg v-else>
      <AnimationVideoPreview
        v-if="video != null"
        :key="videoPreviewKey"
        :video="video"
        :frames-config="gen.framesConfig"
        @ready="videoReady = true"
        @default-frames-config="defaultFramesConfig = $event"
        @update:frames-config="gen.setFramesConfig($event)"
      />
      <GenLoading v-if="finishState.status === 'running'" cover>
        {{ $t({ en: 'Saving animation...', zh: '正在保存动画...' }) }}
      </GenLoading>
      <UIError
        v-else-if="finishState.status === 'failed'"
        cover
        :retry="handleSaveAnimation"
        :back="handleSaveErrorBack"
      >
        {{ $t(finishState.error.userMessage) }}
      </UIError>
    </PreviewWithCheckerboardBg>
    <GenLoading cover :visible="generateState.status === 'running' || (video != null && !videoReady)">
      <template v-if="generateState.status === 'running'">
        {{ $t({ en: 'Generating an animation...', zh: '正在生成动画...' }) }}
        {{ generateState.timeLeft != null ? $t(humanizeTimeLeft(generateState.timeLeft)) : '' }}
      </template>
    </GenLoading>
  </GenPreview>
  <AnimationDetail
    v-else
    :style="{ background: 'transparent' }"
    :animation="gen.result"
    :sound-editable="false"
    @rename="handleRenameAnimation"
  />
</template>
