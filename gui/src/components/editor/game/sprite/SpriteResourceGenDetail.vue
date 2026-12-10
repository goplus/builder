<script lang="ts">
/** Height of the controls area below an animation preview: 54px controls with a 4px gap. */
const animationControlsHeight = 58
const maxPreviewWidth = 640
const previewHorizontalPadding = 48
const minPreviewSize = 80
const minAnimationPreviewWidth = 320
</script>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useContentSize } from '@/utils/dom'
import { ActionException, Cancelled, useMessageHandle } from '@/utils/exception'
import { useI18n } from '@/utils/i18n'
import { useRenderableImage } from '@/utils/img-rendering'
import { CostumeGen } from '@/models/game/gen/costume-gen'
import type { SpriteResourceGen } from '@/models/game/gen/sprite-resource-gen'
import { UIButton, UIEmpty, UIError, UIIcon, UIImg, UITooltip, useConfirmDialog, useMessage } from '@/components/ui'
import { humanizeTimeLeft } from '@/components/asset/gen/common/time-left'
import GenLoading from '@/components/asset/gen/common/GenLoading.vue'
import GenStateFailed from '@/components/asset/gen/common/GenStateFailed.vue'
import CostumeSettingsInput from '@/components/asset/gen/costume/CostumeSettingsInput.vue'
import AnimationSettingsInput from '@/components/asset/gen/animation/AnimationSettingsInput.vue'
import AnimationVideoPreview from '@/components/asset/gen/animation/AnimationVideoPreview.vue'
import { useEditorCtx } from '../EditorContextProvider.vue'

const props = defineProps<{ item: SpriteResourceGen }>()
const editorCtx = useEditorCtx()
const { t } = useI18n()
const confirm = useConfirmDialog()
const message = useMessage()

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
const [image, loadingImage] = useRenderableImage(() => {
  const current = gen.value
  if (current instanceof CostumeGen) return current.image
  const selection = current.referenceImageSelection
  if (selection?.type === 'local-image') return selection.file
  return (current.referenceCostume ?? current.sprite.defaultCostume)?.img ?? null
})
const videoReady = ref(false)
watch(
  () => (gen.value instanceof CostumeGen ? null : gen.value.video),
  () => {
    videoReady.value = false
  }
)
const animationLoadingMounted = ref(false)
watch(
  [() => props.item, () => phase.value.status, videoReady],
  ([item, status, ready], [previousItem]) => {
    if (status === 'running') animationLoadingMounted.value = true
    else if (item !== previousItem || status === 'failed' || ready) animationLoadingMounted.value = false
  },
  { immediate: true }
)

const showAnimationLoading = computed(
  () =>
    !(gen.value instanceof CostumeGen) &&
    (phase.value.status === 'running' ||
      (animationLoadingMounted.value && gen.value.video != null && !videoReady.value))
)
const showLoading = computed(() =>
  gen.value instanceof CostumeGen ? phase.value.status === 'running' : showAnimationLoading.value
)

const preview = ref<HTMLElement | null>(null)
const previewSize = useContentSize(preview)
watch(
  preview,
  (element) => {
    // Seed preview size before the first ResizeObserver notification to avoid an 80x80 first-frame flash.
    if (element != null && previewSize.value == null) {
      previewSize.value = { width: element.clientWidth, height: element.clientHeight }
    }
  },
  { immediate: true }
)

const previewStyle = computed(() => {
  if (failedPhase.value != null || failedFinish.value != null || (!props.item.hasMedia && !showLoading.value)) {
    return { width: '100%', maxWidth: `${maxPreviewWidth}px`, height: '100%' }
  }
  const isCostume = gen.value instanceof CostumeGen
  const controlsHeight = isCostume ? 0 : animationControlsHeight
  const availableWidth = Math.max(
    minPreviewSize,
    Math.min(maxPreviewWidth, (previewSize.value?.width ?? 0) - previewHorizontalPadding)
  )
  const availableHeight = Math.max(minPreviewSize, (previewSize.value?.height ?? 0) - controlsHeight)
  // Keep animation frames aligned with their reference costume; the video itself is contained within the frame.
  const img = image.value
  const ratio = img != null && img.naturalWidth > 0 && img.naturalHeight > 0 ? img.naturalWidth / img.naturalHeight : 1
  const fittedWidth = Math.min(availableWidth, availableHeight * ratio)
  const fittedHeight = Math.min(availableHeight, availableWidth / ratio)
  const minWidth = isCostume ? minPreviewSize : Math.min(availableWidth, minAnimationPreviewWidth)
  return {
    width: `${Math.min(availableWidth, Math.max(minWidth, fittedWidth))}px`,
    height: `${Math.min(availableHeight, Math.max(minPreviewSize, fittedHeight)) + controlsHeight}px`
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
        ? { en: 'Failed to apply costume', zh: '采用造型失败' }
        : { en: 'Failed to apply animation', zh: '采用动画失败' }
    )
  }
  message.success(
    t(
      item.gen instanceof CostumeGen
        ? { en: 'Costume applied', zh: '造型已采用' }
        : { en: 'Animation applied', zh: '动画已采用' }
    )
  )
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
  return !props.item.hasMedia
    ? { en: 'Not generated', zh: '未生成' }
    : { en: `Version ${props.item.index + 1}`, zh: `第 ${props.item.index + 1} 版` }
})
const backToCurrentVersion = computed(() => (props.item.index >= 0 ? () => props.item.select(props.item.index) : null))
</script>

<template>
  <div
    v-radar="{
      name: 'sprite-resource-gen-detail',
      desc: `Detail view of the selected generation \u0022${gen.name}\u0022`,
      attrs: { name: gen.name }
    }"
    class="flex flex-[1_1_0] min-h-0 min-w-0 flex-col items-center gap-3 overflow-y-auto rounded-br-lg bg-grey-200 p-4"
  >
    <div class="flex h-8 w-full flex-none items-center justify-between">
      <template v-if="item.versions.length > 0">
        <div class="flex items-center gap-2">
          <UITooltip>
            {{ $t({ en: 'Previous version', zh: '上一版' }) }}
            <template #trigger>
              <UIButton
                v-radar="{ name: 'previous-version', desc: 'Show the previous generation' }"
                type="white"
                shape="square"
                size="medium"
                class="flex-none"
                :disabled="item.busy || finishing || (item.hasMedia && item.index <= 0)"
                @click="item.previousVersion()"
              >
                <template #icon><UIIcon type="angleLeft" class="size-4" /></template>
              </UIButton>
            </template>
          </UITooltip>
          <span class="min-w-16 text-center text-base text-text tabular-nums whitespace-nowrap" aria-live="polite">
            {{ $t(versionLabel) }}
          </span>
          <UITooltip>
            {{ $t({ en: 'Next version', zh: '下一版' }) }}
            <template #trigger>
              <UIButton
                v-radar="{ name: 'next-version', desc: 'Show the next generation' }"
                type="white"
                shape="square"
                size="medium"
                class="flex-none"
                :disabled="item.busy || finishing || item.index >= item.versions.length - 1"
                @click="item.nextVersion()"
              >
                <template #icon><UIIcon type="angleLeft" class="size-4 rotate-180" /></template>
              </UIButton>
            </template>
          </UITooltip>
        </div>
        <div class="flex items-center gap-2">
          <UIButton
            v-radar="{ name: 'discard-results', desc: 'Discard generated versions' }"
            type="white"
            class="border-transparent! bg-transparent flex-none"
            size="medium"
            :disabled="item.busy || finishing"
            @click="discard"
            >{{ $t({ en: 'Discard', zh: '放弃' }) }}</UIButton
          >
          <UIButton
            v-radar="{ name: 'finish-generation', desc: 'Apply and add this version to the sprite' }"
            type="primary"
            size="medium"
            :disabled="item.busy || finishing || !canFinish"
            :loading="handleFinish.isLoading.value"
            @click="handleFinish.fn"
            >{{ $t({ en: 'Apply', zh: '采用' }) }}</UIButton
          >
        </div>
      </template>
    </div>
    <div ref="preview" class="flex w-full min-h-36 flex-[1_1_0] items-center justify-center">
      <div class="relative overflow-hidden rounded-md" :style="previewStyle">
        <GenStateFailed v-if="failedPhase != null" :state-failed="failedPhase" :back="backToCurrentVersion" />
        <template v-else>
          <template v-if="gen instanceof CostumeGen && gen.image != null">
            <UIImg class="h-full w-full bg-white" :src="image?.src ?? null" :loading="loadingImage" />
            <div
              v-if="phase.status !== 'running'"
              aria-hidden="true"
              class="pointer-events-none absolute inset-0 rounded-md border border-grey-400"
            ></div>
          </template>
          <AnimationVideoPreview
            v-else-if="!(gen instanceof CostumeGen) && gen.video != null"
            :key="`${item.id}:${item.index}:${item.versions.length}`"
            controls-below
            :show-controls="!showAnimationLoading && !finishing && failedFinish == null"
            :inert="finishing || failedFinish != null"
            :video="gen.video"
            :frames-config="gen.framesConfig"
            @ready="videoReady = true"
            @update:frames-config="gen.setFramesConfig($event)"
          />
          <UIEmpty v-else-if="phase.status === 'initial' || phase.status === 'failed'" size="large" img="box">
            <template #default />
          </UIEmpty>
          <GenLoading cover :visible="showLoading">
            <template v-if="gen instanceof CostumeGen">
              {{ $t({ en: 'Generating a costume...', zh: '正在生成造型...' }) }}
            </template>
            <template v-else>
              {{ $t({ en: 'Generating an animation...', zh: '正在生成动画...' }) }}
              {{ phase.status === 'running' && phase.timeLeft != null ? $t(humanizeTimeLeft(phase.timeLeft)) : '' }}
            </template>
          </GenLoading>
          <GenLoading v-if="finishing" cover>{{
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
    <div class="w-full max-w-160 flex-none" :inert="finishing">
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
      <CostumeSettingsInput
        v-if="gen instanceof CostumeGen"
        :gen="gen"
        :submit-type="canFinish ? 'secondary' : 'primary'"
      />
      <AnimationSettingsInput v-else :gen="gen" :submit-type="canFinish ? 'secondary' : 'primary'" />
    </div>
  </div>
</template>
