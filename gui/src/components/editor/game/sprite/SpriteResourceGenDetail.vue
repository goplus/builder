<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from '@/utils/i18n'
import { useContentSize } from '@/utils/dom'
import { ActionException, Cancelled, useMessageHandle } from '@/utils/exception'
import { useRenderableImage } from '@/utils/img-rendering'
import type { Size } from '@/models/common'
import { CostumeGen } from '@/models/game/gen/costume-gen'
import type { SpriteResourceGen } from '@/models/game/gen/sprite-resource-gen'
import { UIButton, UIEmpty, UIError, UIIcon, UIImg, useConfirmDialog } from '@/components/ui'
import { humanizeTimeLeft } from '@/components/asset/gen/common/time-left'
import GenLoading from '@/components/asset/gen/common/GenLoading.vue'
import GenerationGameLoading from '@/components/asset/gen/common/GenerationGameLoading.vue'
import GenStateFailed from '@/components/asset/gen/common/GenStateFailed.vue'
import CostumeSettingsInput from '@/components/asset/gen/costume/CostumeSettingsInput.vue'
import AnimationSettingsInput from '@/components/asset/gen/animation/AnimationSettingsInput.vue'
import AnimationVideoPreview from '@/components/asset/gen/animation/AnimationVideoPreview.vue'
import { useEditorCtx } from '../EditorContextProvider.vue'

const props = defineProps<{ item: SpriteResourceGen }>()
const editorCtx = useEditorCtx()
const { t } = useI18n()
const confirm = useConfirmDialog()

const gen = computed(() => props.item.gen)
const phase = computed(() => (gen.value instanceof CostumeGen ? gen.value.generateState : gen.value.generateVideoState))
const failedPhase = computed(() =>
  phase.value.status === 'failed' && !(phase.value.error instanceof Cancelled) ? phase.value : null
)
const failedFinish = computed(() =>
  gen.value.finishState.status === 'failed' && !(gen.value.finishState.error instanceof Cancelled)
    ? gen.value.finishState
    : null
)
const preview = ref<HTMLElement | null>(null)
const previewSize = useContentSize(preview)
const [image, loadingImage] = useRenderableImage(() => (gen.value instanceof CostumeGen ? gen.value.image : null))
const animationMediaSize = ref<Size | null>(null)
watch(
  () => (gen.value instanceof CostumeGen ? null : gen.value.video),
  () => {
    animationMediaSize.value = null
  }
)
const previewStyle = computed(() => {
  const isCostume = gen.value instanceof CostumeGen
  if (isCostume && gen.value.image == null && phase.value.status !== 'running') {
    return { width: '100%', maxWidth: '640px', height: '100%' }
  }
  const mediaSize = isCostume
    ? image.value == null
      ? { width: 1, height: 1 }
      : { width: image.value.naturalWidth, height: image.value.naturalHeight }
    : animationMediaSize.value
  if (mediaSize == null || mediaSize.width <= 0 || mediaSize.height <= 0) {
    return { width: '100%', maxWidth: '640px', height: '100%' }
  }
  // The animation's controls below the video are 24px tall with a 12px gap.
  const controlsHeight = isCostume ? 0 : 36
  const width = Math.max(80, Math.min(640, (previewSize.value?.width ?? 0) - 48))
  const height = Math.max(80, (previewSize.value?.height ?? 0) - controlsHeight)
  const ratio = mediaSize.width / mediaSize.height
  return {
    width: `${Math.min(width, height * ratio)}px`,
    height: `${Math.min(height, width / ratio) + controlsHeight}px`
  }
})

const handleFinish = useMessageHandle(async () => {
  const item = props.item
  try {
    await editorCtx.state.genState.spriteResources.finish(item, editorCtx.state.history)
  } catch (err) {
    // `gen.finishState` already renders an inline cover error with Retry/Back.
    if (err instanceof Cancelled || item.gen.finishState.status === 'failed') return
    throw new ActionException(
      err,
      item.gen instanceof CostumeGen
        ? { en: 'Failed to finish costume generation', zh: '完成造型生成失败' }
        : { en: 'Failed to finish animation generation', zh: '完成动画生成失败' }
    )
  }
})
const finishing = computed(() => handleFinish.isLoading.value || gen.value.finishState.status === 'running')

const discard = useMessageHandle(async () => {
  const item = props.item
  await confirm({
    type: 'warning',
    title: t({ en: 'Discard generated versions?', zh: '放弃生成结果？' }),
    content: t({
      en: `All generated versions of "${item.gen.name}" will be removed.`,
      zh: `将移除“${item.gen.name}”的所有生成结果。`
    }),
    confirmText: t({ en: 'Discard', zh: '放弃' })
  })
  item.discard()
}).fn

const canFinish = computed(
  () => props.item.hasMedia && (gen.value instanceof CostumeGen || gen.value.framesConfig != null)
)
const versionLabel = computed(() => {
  if (failedPhase.value != null) return { en: 'Generation failed', zh: '生成失败' }
  if (phase.value.status === 'running') return { en: 'Generating...', zh: '生成中...' }
  return props.item.index < 0
    ? { en: 'Not generated', zh: '未生成' }
    : { en: `Version ${props.item.index + 1}`, zh: `第 ${props.item.index + 1} 版` }
})
const backToCurrentVersion = computed(() =>
  props.item.versions.length > 0 && props.item.index >= 0 ? () => props.item.select(props.item.index) : null
)
</script>

<template>
  <div class="flex flex-1 min-h-0 min-w-0 flex-col items-center gap-3 overflow-y-auto bg-grey-200 p-4">
    <div class="flex h-8 w-full shrink-0 items-center justify-between">
      <template v-if="item.versions.length > 0">
        <div class="flex items-center gap-2">
          <UIButton
            v-radar="{ name: 'previous-version', desc: 'Show the previous generation' }"
            type="white"
            shape="square"
            size="medium"
            :title="$t({ en: 'Previous version', zh: '上一版' })"
            :disabled="item.busy || item.index < 0"
            @click="item.previousVersion()"
          >
            <template #icon><UIIcon type="angleLeft" /></template>
          </UIButton>
          <span class="text-sm text-text tabular-nums" aria-live="polite">{{ $t(versionLabel) }}</span>
          <UIButton
            v-radar="{ name: 'next-version', desc: 'Show the next generation' }"
            type="white"
            shape="square"
            size="medium"
            :title="$t({ en: 'Next version', zh: '下一版' })"
            :disabled="item.busy || item.index >= item.versions.length - 1"
            @click="item.nextVersion()"
          >
            <template #icon><UIIcon type="angleLeft" class="rotate-180" /></template>
          </UIButton>
        </div>
        <div class="flex gap-2">
          <UIButton
            v-radar="{ name: 'discard-results', desc: 'Discard generated versions' }"
            type="white"
            class="border-transparent! bg-transparent"
            size="medium"
            :disabled="item.busy"
            @click="discard"
            >{{ $t({ en: 'Discard', zh: '放弃' }) }}</UIButton
          >
          <UIButton
            v-radar="{ name: 'finish-generation', desc: 'Finish and add this version to the sprite' }"
            type="primary"
            size="medium"
            :disabled="item.busy || !canFinish"
            :loading="handleFinish.isLoading.value"
            @click="handleFinish.fn"
            >{{ $t({ en: 'Finish', zh: '完成' }) }}</UIButton
          >
        </div>
      </template>
    </div>
    <div ref="preview" class="flex w-full min-h-32 flex-1 items-center justify-center">
      <div class="relative overflow-hidden rounded-md" :style="previewStyle">
        <GenStateFailed v-if="failedPhase != null" :state-failed="failedPhase" :back="backToCurrentVersion" />
        <template v-else>
          <template v-if="gen instanceof CostumeGen && gen.image != null">
            <UIImg class="h-full w-full bg-white" :src="image?.src ?? null" :loading="loadingImage" />
          </template>
          <AnimationVideoPreview
            v-else-if="!(gen instanceof CostumeGen) && gen.video != null"
            :key="`${item.id}:${item.index}:${item.versions.length}`"
            controls-below
            :inert="finishing"
            :video="gen.video"
            :frames-config="gen.framesConfig"
            @update:frames-config="gen.setFramesConfig($event)"
            @update:media-size="animationMediaSize = $event"
          />
          <UIEmpty v-else-if="phase.status === 'initial' || phase.status === 'failed'" size="large" img="box">
            <template #default />
          </UIEmpty>
          <GenLoading v-if="gen instanceof CostumeGen && phase.status === 'running'" cover>
            {{ $t({ en: 'Generating costume...', zh: '正在生成造型...' }) }}
            {{ phase.timeLeft != null ? $t(humanizeTimeLeft(phase.timeLeft)) : '' }}
          </GenLoading>
          <GenerationGameLoading
            v-else-if="!(gen instanceof CostumeGen)"
            cover
            :visible="phase.status === 'running'"
            :completed="phase.status === 'finished'"
          >
            {{ $t({ en: 'Generating animation...', zh: '正在生成动画...' }) }}
            {{ phase.status === 'running' && phase.timeLeft != null ? $t(humanizeTimeLeft(phase.timeLeft)) : '' }}
          </GenerationGameLoading>
          <GenLoading v-if="gen.finishState.status === 'running'" cover>{{
            $t(
              gen instanceof CostumeGen
                ? { en: 'Saving costume...', zh: '正在保存造型...' }
                : { en: 'Saving animation...', zh: '正在保存动画...' }
            )
          }}</GenLoading>
          <UIError
            v-else-if="failedFinish != null"
            cover
            :retry="handleFinish.fn"
            :back="() => gen.resetFinishState()"
            >{{ $t(failedFinish.error.userMessage) }}</UIError
          >
        </template>
      </div>
    </div>
    <div class="w-full max-w-160 shrink-0" :inert="finishing">
      <p
        v-if="item.suggested && item.versions.length === 0 && phase.status === 'initial'"
        class="mb-2 text-center text-sm text-hint-2"
      >
        {{
          $t(
            gen instanceof CostumeGen
              ? {
                  en: 'AI suggested adding this costume. You can edit the description below.',
                  zh: '这是 AI 建议添加的造型，你可以修改下方描述。'
                }
              : {
                  en: 'AI suggested adding this animation. You can edit the description below.',
                  zh: '这是 AI 建议添加的动画，你可以修改下方描述。'
                }
          )
        }}
      </p>
      <CostumeSettingsInput v-if="gen instanceof CostumeGen" :gen="gen" />
      <AnimationSettingsInput v-else :gen="gen" />
    </div>
  </div>
</template>
