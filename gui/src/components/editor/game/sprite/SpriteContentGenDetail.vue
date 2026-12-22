<script lang="ts">
import type { Size } from '@/models/common'
import { Animation } from '@/models/game/animation'
import { Costume } from '@/models/game/costume'

/** Height of the controls area below an animation preview: 54px controls with a 4px gap. */
const animationControlsHeight = 58
const maxPreviewWidth = 640
const previewHorizontalPadding = 48
const minPreviewSize = 80
const minAnimationPreviewWidth = 320

/** Keeps the reference costume's pivot offset from its image center on the generated content. */
function alignPivot(content: Costume | Animation, reference: Costume, referenceSize: Size) {
  const delta = { x: reference.pivot.x - referenceSize.width / 2, y: reference.pivot.y - referenceSize.height / 2 }
  if (content instanceof Costume) content.setPivot({ x: content.pivot.x + delta.x, y: content.pivot.y + delta.y })
  else content.applyCostumesPivotChange(delta)
}
</script>

<script setup lang="ts">
import { computed, onScopeDispose, ref, watch } from 'vue'
import { AnimationLoopMode } from '@/apis/common'
import { extractAudioClip } from '@/utils/audio'
import { useContentSize } from '@/utils/dom'
import { ActionException, Cancelled, useMessageHandle } from '@/utils/exception'
import { useI18n } from '@/utils/i18n'
import { useRenderableImage } from '@/utils/img-rendering'
import { fromBlob } from '@/models/common/file'
import { AnimationSoundPlayback } from '@/models/game/animation'
import { AnimationGen, type AnimationGenSubmitInput, type FramesConfig } from '@/models/game/gen/animation-gen'
import { CostumeGen, type CostumeGenSubmitInput } from '@/models/game/gen/costume-gen'
import { Sound } from '@/models/game/sound'
import { Sprite } from '@/models/game/sprite'
import {
  UIButton,
  UIEmpty,
  UIError,
  UIIcon,
  UIImg,
  UITooltip,
  useConfirmDialog,
  useMessage,
  useModal
} from '@/components/ui'
import { humanizeTimeLeft } from '@/components/asset/gen/common/time-left'
import GenLoading from '@/components/asset/gen/common/GenLoading.vue'
import GenStateFailed from '@/components/asset/gen/common/GenStateFailed.vue'
import CostumeSettingsInput from '@/components/asset/gen/costume/CostumeSettingsInput.vue'
import AnimationSettingsInput from '@/components/asset/gen/animation/AnimationSettingsInput.vue'
import AnimationVideoPreview from '@/components/asset/gen/animation/AnimationVideoPreview.vue'
import { useEditorCtx } from '../EditorContextProvider.vue'
import AnimationSoundModal from './AnimationSoundModal.vue'

const props = defineProps<{ gen: CostumeGen | AnimationGen }>()
const editorCtx = useEditorCtx()
const { t } = useI18n()
const confirm = useConfirmDialog()
const selectAnimationSound = useModal(AnimationSoundModal)
const message = useMessage()
const scopeCtrl = new AbortController()
onScopeDispose(() => scopeCtrl.abort(new Cancelled('unmounted')))

const phase = computed(() => editorCtx.state.genState.getGenerateState(props.gen))
const finishState = computed(() => editorCtx.state.genState.getFinishState(props.gen))
const media = computed(() => editorCtx.state.genState.getMedia(props.gen))
const busy = computed(() => editorCtx.state.genState.isBusy(props.gen))
const canGoPreviousVersion = computed(() => editorCtx.state.genState.canGoPreviousVersion(props.gen))
const failedPhase = computed(() => (phase.value.status === 'failed' ? phase.value : null))
const failedFinish = computed(() => (finishState.value.status === 'failed' ? finishState.value : null))
const [image, loadingImage] = useRenderableImage(() => {
  const current = props.gen
  if (current instanceof CostumeGen) return media.value
  const selection = current.currentVersion?.referenceImageSelection ?? current.referenceImageSelection
  if (selection?.type === 'local-image') return selection.file
  return (current.referenceCostume ?? current.sprite?.defaultCostume)?.img ?? null
})
const videoReady = ref(false)
const defaultFramesConfig = ref<FramesConfig | null>(null)
watch(
  () => (props.gen instanceof CostumeGen ? null : media.value),
  () => {
    videoReady.value = false
    defaultFramesConfig.value = null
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
    !(props.gen instanceof CostumeGen) &&
    (phase.value.status === 'running' || (animationLoadingMounted.value && media.value != null && !videoReady.value))
)
const showLoading = computed(() =>
  props.gen instanceof CostumeGen ? phase.value.status === 'running' : showAnimationLoading.value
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
  if (failedPhase.value != null || failedFinish.value != null || (media.value == null && !showLoading.value)) {
    return { width: '100%', maxWidth: `${maxPreviewWidth}px`, height: '100%' }
  }
  const isCostume = props.gen instanceof CostumeGen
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

function assertGenActive(spriteId: string | null, target: CostumeGen | AnimationGen) {
  const currentSprite = spriteId == null ? null : editorCtx.project.sprites.find((s) => s.id === spriteId)
  const currentGen =
    currentSprite == null
      ? null
      : target instanceof CostumeGen
        ? currentSprite.costumeGens.find((g) => g.id === target.id)
        : currentSprite.animationGens.find((g) => g.id === target.id)
  if (currentGen !== target) throw new Cancelled('Generation removed')
}

function handleGenerate(input: CostumeGenSubmitInput | AnimationGenSubmitInput) {
  const current = props.gen
  const spriteId = current.parent instanceof Sprite ? current.parent.id : null
  const action = {
    name:
      current instanceof CostumeGen
        ? { en: 'Generate costume', zh: '生成造型' }
        : { en: 'Generate animation', zh: '生成动画' }
  }
  return editorCtx.state.genState.startGenerate(current, input, (commit) =>
    editorCtx.state.history.doAction(action, commit, () => assertGenActive(spriteId, current))
  )
}

// Keep one action object per component instance (keyed by gen.id) so consecutive trims merge within one gen only.
const updateFramesConfigAction = {
  name: { en: 'Update animation frames', zh: '调整动画帧范围' },
  mergeable: true
}

const handleUpdateFramesConfig = useMessageHandle(
  (config: FramesConfig) => {
    const current = props.gen
    if (!(current instanceof AnimationGen)) return
    const spriteId = current.parent instanceof Sprite ? current.parent.id : null
    return editorCtx.state.history.doAction(
      updateFramesConfigAction,
      () => current.setFramesConfig(config),
      () => assertGenActive(spriteId, current)
    )
  },
  { en: 'Failed to update animation frames', zh: '调整动画帧范围失败' }
).fn

const promptingSound = ref(false)

async function resolveAnimationSound(spriteId: string, target: AnimationGen, framesConfig: FramesConfig | null) {
  const video = editorCtx.state.genState.getMedia(target)
  if (video == null || framesConfig == null || framesConfig.duration <= 0) return null
  let clip: Blob | null = null
  let bindSound = false
  promptingSound.value = true
  try {
    const ab = await video.arrayBuffer(scopeCtrl.signal)
    try {
      clip = await extractAudioClip(ab, (framesConfig.startTime ?? 0) / 1000, framesConfig.duration / 1000)
    } catch {
      // Media has no decodable audio track; treat as silent and skip the modal.
      clip = null
    }
    assertGenActive(spriteId, target)
    if (clip != null) {
      bindSound = await selectAnimationSound({}, { signal: scopeCtrl.signal })
      assertGenActive(spriteId, target)
    }
  } finally {
    promptingSound.value = false
  }
  if (!bindSound || clip == null) return null
  const sound = await Sound.create(target.settings.name, fromBlob(`${target.settings.name}.wav`, clip))
  try {
    assertGenActive(spriteId, target)
    return sound
  } catch (err) {
    sound.dispose()
    throw err
  }
}

async function finishGen(target: CostumeGen | AnimationGen) {
  if (!(target.parent instanceof Sprite)) throw new Cancelled('Generation removed')
  const spriteId = target.parent.id
  const id = target.id
  const reference = target.versionReferenceCostume
  const framesConfig = target instanceof AnimationGen ? target.framesConfig ?? defaultFramesConfig.value : null
  const sound = target instanceof AnimationGen ? await resolveAnimationSound(spriteId, target, framesConfig) : null
  let resource: Costume | Animation
  try {
    // Keep the same list selection when finish, undo or redo swaps a generation and its content.
    resource =
      target.result ??
      (target instanceof AnimationGen
        ? await editorCtx.state.genState.finish(target, { id, framesConfig })
        : await editorCtx.state.genState.finish(target, { id }))
  } catch (err) {
    sound?.dispose()
    throw err
  }
  let soundAdded = false
  try {
    // Measure outside the history lock so that undo stays available while the image loads.
    const referenceSize = reference == null ? null : await reference.getSize()
    const action = {
      name:
        resource instanceof Costume ? { en: 'Add costume', zh: '添加造型' } : { en: 'Add animation', zh: '添加动画' }
    }
    return await editorCtx.state.history.doAction(
      action,
      () => {
        const currentSprite = editorCtx.project.sprites.find((s) => s.id === spriteId)!
        // The reference costume may have been removed while finishing was in flight.
        const liveReference =
          reference != null && currentSprite.costumes.some((c) => c.id === reference.id) ? reference : null
        if (liveReference != null && referenceSize != null) alignPivot(resource, liveReference, referenceSize)
        if (resource instanceof Costume) {
          // Remove the gen before adding the costume so bidirectional name checks do not conflict with itself.
          currentSprite.removeCostumeGen(id)
          currentSprite.addCostume(resource)
          currentSprite.setDefaultCostume(resource.id)
        } else {
          const boundStates = target instanceof AnimationGen ? [...target.boundStates] : []
          const loopMode =
            target instanceof AnimationGen
              ? (target.currentVersion?.settings ?? target.settings).loopMode
              : AnimationLoopMode.NonLoopable
          if (sound != null) {
            editorCtx.project.addSound(sound)
            soundAdded = true
            resource.setSound(sound.id)
            resource.setSoundPlayback(
              loopMode === AnimationLoopMode.Loopable ? AnimationSoundPlayback.Loop : AnimationSoundPlayback.Once
            )
          } else {
            resource.setSound(null)
            resource.setSoundPlayback(AnimationSoundPlayback.Once)
          }
          currentSprite.removeAnimationGen(id)
          currentSprite.addAnimation(resource)
          currentSprite.setAnimationBoundStates(resource.id, boundStates, false)
        }
        return resource
      },
      () => assertGenActive(spriteId, target)
    )
  } catch (err) {
    if (!soundAdded) sound?.dispose()
    if (target.result === resource) {
      editorCtx.state.genState.resetFinishState(target)
      if (resource instanceof Animation) resource.dispose()
    }
    throw err
  }
}

let finishInFlight = false
const handleFinish = useMessageHandle(async () => {
  if (finishInFlight) return
  finishInFlight = true
  const current = props.gen
  try {
    await finishGen(current)
  } catch (err) {
    // `finishState` already renders an inline cover error with Retry/Back.
    if (err instanceof Cancelled || editorCtx.state.genState.getFinishState(current).status === 'failed') return
    throw new ActionException(
      err,
      current instanceof CostumeGen
        ? { en: 'Failed to apply costume', zh: '采用造型失败' }
        : { en: 'Failed to apply animation', zh: '采用动画失败' }
    )
  } finally {
    finishInFlight = false
  }
  message.success(
    t(
      current instanceof CostumeGen
        ? { en: 'Costume applied', zh: '造型已采用' }
        : { en: 'Animation applied', zh: '动画已采用' }
    )
  )
})
const applying = computed(() => handleFinish.isLoading.value || finishState.value.status === 'running')
const finishing = computed(
  () => (handleFinish.isLoading.value && !promptingSound.value) || finishState.value.status === 'running'
)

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
    () => editorCtx.state.genState.discard(current),
    () => assertGenActive(spriteId, current)
  )
}).fn

const effectiveFramesConfig = computed(() =>
  props.gen instanceof AnimationGen ? props.gen.framesConfig ?? defaultFramesConfig.value : null
)
const canFinish = computed(
  () => media.value != null && (props.gen instanceof CostumeGen || effectiveFramesConfig.value != null)
)
const versionLabel = computed(() => {
  if (failedPhase.value != null) return { en: 'Generation failed', zh: '生成失败' }
  if (phase.value.status === 'running') return { en: 'Generating...', zh: '生成中...' }
  return media.value == null
    ? { en: 'Not generated', zh: '未生成' }
    : { en: `Version ${props.gen.versionIndex + 1}`, zh: `第 ${props.gen.versionIndex + 1} 版` }
})
const backToPreviousVersion = computed(() =>
  canGoPreviousVersion.value ? () => editorCtx.state.genState.previousVersion(props.gen) : null
)
</script>

<template>
  <div
    v-radar="{
      name: 'sprite-content-gen-detail',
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
                :disabled="!canGoPreviousVersion || applying"
                @click="editorCtx.state.genState.previousVersion(gen)"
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
                :disabled="busy || applying || gen.versionIndex >= gen.versions.length - 1"
                @click="editorCtx.state.genState.nextVersion(gen)"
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
            :disabled="busy || applying"
            @click="discard"
            >{{ $t({ en: 'Discard', zh: '放弃' }) }}</UIButton
          >
          <UIButton
            v-radar="{ name: 'finish-generation', desc: 'Apply and add this version to the sprite' }"
            type="primary"
            size="medium"
            :disabled="busy || applying || !canFinish"
            :loading="finishing"
            @click="handleFinish.fn"
            >{{ $t({ en: 'Apply', zh: '采用' }) }}</UIButton
          >
        </div>
      </template>
    </div>
    <div ref="preview" class="flex w-full min-h-36 flex-[1_1_0] items-center justify-center">
      <div class="relative overflow-hidden rounded-md" :style="previewStyle">
        <GenStateFailed v-if="failedPhase != null" :state-failed="failedPhase" :back="backToPreviousVersion" />
        <template v-else>
          <template v-if="gen instanceof CostumeGen && media != null">
            <UIImg class="h-full w-full bg-white" :src="image?.src ?? null" :loading="loadingImage" />
            <div
              v-if="phase.status !== 'running'"
              aria-hidden="true"
              class="pointer-events-none absolute inset-0 rounded-md border border-grey-400"
            ></div>
          </template>
          <AnimationVideoPreview
            v-else-if="!(gen instanceof CostumeGen) && media != null"
            :key="`${gen.id}:${gen.currentTaskId ?? ''}`"
            controls-below
            sound-enabled
            :show-controls="!showAnimationLoading && !finishing && failedFinish == null"
            :inert="finishing || failedFinish != null"
            :video="media"
            :frames-config="gen.framesConfig"
            @ready="videoReady = true"
            @default-frames-config="defaultFramesConfig = $event"
            @update:frames-config="handleUpdateFramesConfig($event)"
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
            :back="() => editorCtx.state.genState.resetFinishState(gen)"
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
        :generate="handleGenerate"
      />
      <AnimationSettingsInput
        v-else
        :gen="gen"
        :project="editorCtx.project"
        :submit-type="canFinish ? 'secondary' : 'primary'"
        :generate="handleGenerate"
      />
    </div>
  </div>
</template>
