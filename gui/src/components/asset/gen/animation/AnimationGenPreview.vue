<script lang="ts" setup>
import { computed, ref, watch } from 'vue'
import { useMessageHandle } from '@/utils/exception'
import type { AnimationGen, FramesConfig } from '@/models/game/gen/animation-gen'
import { UIButton, UIError } from '@/components/ui'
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

const renameAnimation = useRenameAnimationGen()
const handleRenameAnimation = useMessageHandle(() => renameAnimation(props.gen), {
  en: 'Failed to rename animation',
  zh: '重命名动画失败'
}).fn

const defaultFramesConfig = ref<FramesConfig | null>(null)
const effectiveFramesConfig = computed(() => props.gen.framesConfig ?? defaultFramesConfig.value)

const canSaveAnimation = computed(() => {
  const { video, result } = props.gen
  return video != null && effectiveFramesConfig.value != null && result == null
})

const savingAnimation = computed(() => {
  const gen = props.gen
  return gen.finishState.status === 'running'
})

async function handleSaveAnimation() {
  const gen = props.gen
  await gen.finish(undefined, effectiveFramesConfig.value)
}

function handleSaveErrorBack() {
  const gen = props.gen
  gen.resetFinishState()
}

// Use a computed key to force re-mount AnimationVideoPreview when video file changes
// TODO: improve AnimationVideoPreview to handle video file changes without re-mounting
const videoPreviewKey = computed(() => {
  const gen = props.gen
  return gen.name + ':' + (gen.video != null ? gen.video.name : '')
})
const videoReady = ref(false)
watch(
  () => props.gen.video,
  () => {
    videoReady.value = false
    defaultFramesConfig.value = null
  }
)
</script>

<template>
  <GenPreview v-if="gen.result == null" class="absolute inset-0" :name="gen.name" @rename="handleRenameAnimation">
    <template v-if="canSaveAnimation" #ops>
      <UIButton type="green" :loading="savingAnimation" @click="handleSaveAnimation">{{
        $t({ en: 'Save animation', zh: '保存动画' })
      }}</UIButton>
    </template>
    <GenStateFailed v-if="gen.generateVideoState.status === 'failed'" :state-failed="gen.generateVideoState" />
    <PreviewWithCheckerboardBg v-else>
      <AnimationVideoPreview
        v-if="gen.video != null"
        :key="videoPreviewKey"
        :video="gen.video"
        :frames-config="gen.framesConfig"
        @ready="videoReady = true"
        @default-frames-config="defaultFramesConfig = $event"
        @update:frames-config="gen.setFramesConfig($event)"
      />
      <GenLoading v-if="gen.finishState.status === 'running'" cover>
        {{ $t({ en: 'Saving animation...', zh: '正在保存动画...' }) }}
      </GenLoading>
      <UIError
        v-else-if="gen.finishState.status === 'failed'"
        cover
        :retry="handleSaveAnimation"
        :back="handleSaveErrorBack"
      >
        {{ $t(gen.finishState.error.userMessage) }}
      </UIError>
    </PreviewWithCheckerboardBg>
    <GenLoading cover :visible="gen.generateVideoState.status === 'running' || (gen.video != null && !videoReady)">
      <template v-if="gen.generateVideoState.status === 'running'">
        {{ $t({ en: 'Generating an animation...', zh: '正在生成动画...' }) }}
        {{ gen.generateVideoState.timeLeft != null ? $t(humanizeTimeLeft(gen.generateVideoState.timeLeft)) : '' }}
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
