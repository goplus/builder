<script lang="ts">
import type { Size } from '@/models/common'
import type { Animation } from '@/models/game/animation'
import { Costume } from '@/models/game/costume'

/** Height of the controls area below an animation preview: 54px controls with a 4px gap. */
const animationControlsHeight = 58
const maxPreviewWidth = 640
const previewHorizontalPadding = 48
const minPreviewSize = 80
const minAnimationPreviewWidth = 320

/** Keeps the reference costume's pivot offset from its image center on the generated resource. */
function alignPivot(resource: Costume | Animation, reference: Costume, rawSize: Size) {
  const size = reference.getSizeFromRaw(rawSize)
  const delta = { x: reference.pivot.x - size.width / 2, y: reference.pivot.y - size.height / 2 }
  if (resource instanceof Costume) resource.setPivot({ x: resource.pivot.x + delta.x, y: resource.pivot.y + delta.y })
  else resource.applyCostumesPivotChange(delta)
}
</script>

<script setup lang="ts">
import { isEqual } from 'lodash'
import { computed, ref, watch } from 'vue'
import { useContentSize } from '@/utils/dom'
import { ActionException, Cancelled, DefaultException, useMessageHandle } from '@/utils/exception'
import { useI18n } from '@/utils/i18n'
import { useRenderableImage } from '@/utils/img-rendering'
import { getImageSize } from '@/models/common/file'
import { AnimationGen } from '@/models/game/gen/animation-gen'
import { CostumeGen } from '@/models/game/gen/costume-gen'
import { Sprite } from '@/models/game/sprite'
import { UIButton, UIEmpty, UIError, UIIcon, UIImg, UITooltip, useConfirmDialog, useMessage } from '@/components/ui'
import { humanizeTimeLeft } from '@/components/asset/gen/common/time-left'
import GenLoading from '@/components/asset/gen/common/GenLoading.vue'
import GenStateFailed from '@/components/asset/gen/common/GenStateFailed.vue'
import CostumeSettingsInput from '@/components/asset/gen/costume/CostumeSettingsInput.vue'
import AnimationSettingsInput from '@/components/asset/gen/animation/AnimationSettingsInput.vue'
import AnimationVideoPreview from '@/components/asset/gen/animation/AnimationVideoPreview.vue'
import { useEditorCtx } from '../EditorContextProvider.vue'

const props = defineProps<{ gen: CostumeGen | AnimationGen }>()
const editorCtx = useEditorCtx()
const { t } = useI18n()
const confirm = useConfirmDialog()
const message = useMessage()

const gen = computed(() => props.gen)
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
  return (current.referenceCostume ?? current.sprite?.defaultCostume)?.img ?? null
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
  [() => props.gen, () => phase.value.status, videoReady],
  ([currentGen, status, ready], [previousGen]) => {
    if (status === 'running') animationLoadingMounted.value = true
    else if (currentGen !== previousGen || status === 'failed' || ready) animationLoadingMounted.value = false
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
  if (failedPhase.value != null || failedFinish.value != null || (!gen.value.hasMedia && !showLoading.value)) {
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

function handleGenerateStart(fn: () => Promise<void>) {
  const action = {
    name:
      props.gen instanceof CostumeGen
        ? { en: 'Generate costume', zh: '生成造型' }
        : { en: 'Generate animation', zh: '生成动画' }
  }
  return editorCtx.state.history.doAction(action, fn)
}

async function finishGen(target: CostumeGen | AnimationGen) {
  const sprite = target.parent instanceof Sprite ? target.parent : null
  if (sprite == null) throw new Cancelled('Generation removed')
  const belongsToSprite =
    target instanceof CostumeGen ? sprite.costumeGens.includes(target) : sprite.animationGens.includes(target)
  if (!belongsToSprite) throw new Cancelled('Generation removed')
  if (target.busy) {
    throw new DefaultException({
      en: 'generation is still in progress',
      zh: '生成尚未完成'
    })
  }
  const spriteId = sprite.id
  const id = target.id
  const media = target instanceof CostumeGen ? target.image : target.video
  const framesConfig = target instanceof AnimationGen ? target.framesConfig : null
  const referenceImage = target.versionReferenceCostume?.img ?? null
  // Keep the same list selection when finish, undo or redo swaps a generation and its resource.
  const resource = target.result ?? (await target.finish(id))
  try {
    // Measure outside the history lock so that undo stays available while the image loads.
    const rawSize = referenceImage == null ? null : await getImageSize(referenceImage)
    const action = {
      name:
        resource instanceof Costume ? { en: 'Add costume', zh: '添加造型' } : { en: 'Add animation', zh: '添加动画' }
    }
    return await editorCtx.state.history.doAction(
      action,
      () => {
        const currentSprite = editorCtx.project.sprites.find((s) => s.id === spriteId)!
        const reference = target.versionReferenceCostume
        if (reference != null && rawSize != null) alignPivot(resource, reference, rawSize)
        if (resource instanceof Costume) {
          // Remove the gen before adding the costume so bidirectional name checks do not conflict with itself.
          currentSprite.removeCostumeGen(id)
          currentSprite.addCostume(resource)
          currentSprite.setDefaultCostume(resource.id)
        } else {
          const boundStates = target instanceof AnimationGen ? [...target.boundStates] : []
          currentSprite.removeAnimationGen(id)
          currentSprite.addAnimation(resource)
          currentSprite.setAnimationBoundStates(resource.id, boundStates, false)
        }
        return resource
      },
      () => {
        const currentSprite = editorCtx.project.sprites.find((s) => s.id === spriteId)
        if (currentSprite == null) throw new Cancelled('Generation removed')
        const currentGen =
          target instanceof CostumeGen
            ? currentSprite.costumeGens.find((g) => g.id === id)
            : currentSprite.animationGens.find((g) => g.id === id)
        if (currentGen !== target) throw new Cancelled('Generation removed')
        const currentMedia = target instanceof CostumeGen ? target.image : target.video
        const currentFrames = target instanceof AnimationGen ? target.framesConfig : null
        if (currentMedia !== media || !isEqual(currentFrames, framesConfig)) {
          throw new DefaultException({
            en: 'generation output changed, review it and try again',
            zh: '生成内容已变化，请查看后重试'
          })
        }
        if ((target.versionReferenceCostume?.img ?? null) !== referenceImage) {
          throw new DefaultException({
            en: 'reference costume changed, try again',
            zh: '参考造型已变化，请重试'
          })
        }
      }
    )
  } catch (err) {
    if (target.result === resource) target.resetFinishState()
    throw err
  }
}

const handleFinish = useMessageHandle(async () => {
  const current = props.gen
  try {
    await finishGen(current)
  } catch (err) {
    // `gen.finishState` already renders an inline cover error with Retry/Back.
    if (err instanceof Cancelled || current.finishState.status === 'failed') return
    throw new ActionException(
      err,
      current instanceof CostumeGen
        ? { en: 'Failed to apply costume', zh: '采用造型失败' }
        : { en: 'Failed to apply animation', zh: '采用动画失败' }
    )
  }
  message.success(
    t(
      current instanceof CostumeGen
        ? { en: 'Costume applied', zh: '造型已采用' }
        : { en: 'Animation applied', zh: '动画已采用' }
    )
  )
})
const finishing = computed(() => handleFinish.isLoading.value || gen.value.finishState.status === 'running')

const discard = useMessageHandle(async () => {
  const current = props.gen
  const spriteId = current.parent instanceof Sprite ? current.parent.id : null
  await confirm({
    type: 'warning',
    title: t({ en: 'Discard generated versions?', zh: '放弃生成结果？' }),
    content: t({
      en: `All generated versions of "${current.name}" will be removed.`,
      zh: `将移除“${current.name}”的所有生成结果。`
    }),
    confirmText: t({ en: 'Discard', zh: '放弃' })
  })
  const action = {
    name:
      current instanceof CostumeGen
        ? { en: 'Discard generated costume', zh: '放弃生成的造型' }
        : { en: 'Discard generated animation', zh: '放弃生成的动画' }
  }
  await editorCtx.state.history.doAction(
    action,
    () => current.discard(),
    () => {
      const currentSprite = spriteId == null ? null : editorCtx.project.sprites.find((s) => s.id === spriteId)
      const currentGen =
        currentSprite == null
          ? null
          : current instanceof CostumeGen
            ? currentSprite.costumeGens.find((g) => g.id === current.id)
            : currentSprite.animationGens.find((g) => g.id === current.id)
      if (currentGen !== current || current.busy || current.versions.length === 0) {
        throw new Cancelled('Generation state changed')
      }
    }
  )
}).fn

const canFinish = computed(
  () => gen.value.hasMedia && (gen.value instanceof CostumeGen || gen.value.framesConfig != null)
)
const versionLabel = computed(() => {
  if (failedPhase.value != null) return { en: 'Generation failed', zh: '生成失败' }
  if (phase.value.status === 'running') return { en: 'Generating...', zh: '生成中...' }
  return !gen.value.hasMedia
    ? { en: 'Not generated', zh: '未生成' }
    : { en: `Version ${gen.value.versionIndex + 1}`, zh: `第 ${gen.value.versionIndex + 1} 版` }
})
const backToCurrentVersion = computed(() =>
  gen.value.versionIndex >= 0 ? () => gen.value.selectVersion(gen.value.versionIndex) : null
)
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
      <template v-if="gen.versions.length > 0">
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
                :disabled="gen.busy || finishing || (gen.hasMedia && gen.versionIndex <= 0)"
                @click="gen.previousVersion()"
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
                :disabled="gen.busy || finishing || gen.versionIndex >= gen.versions.length - 1"
                @click="gen.nextVersion()"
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
            :disabled="gen.busy || finishing"
            @click="discard"
            >{{ $t({ en: 'Discard', zh: '放弃' }) }}</UIButton
          >
          <UIButton
            v-radar="{ name: 'finish-generation', desc: 'Apply and add this version to the sprite' }"
            type="primary"
            size="medium"
            :disabled="gen.busy || finishing || !canFinish"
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
            :key="`${gen.id}:${gen.versionIndex}:${gen.versions.length}`"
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
        v-if="gen.suggested && gen.versions.length === 0 && phase.status === 'initial'"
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
        :project="editorCtx.project"
        :submit-type="canFinish ? 'secondary' : 'primary'"
        :on-generate-start="handleGenerateStart"
      />
      <AnimationSettingsInput
        v-else
        :gen="gen"
        :project="editorCtx.project"
        :submit-type="canFinish ? 'secondary' : 'primary'"
        :on-generate-start="handleGenerateStart"
      />
    </div>
  </div>
</template>
