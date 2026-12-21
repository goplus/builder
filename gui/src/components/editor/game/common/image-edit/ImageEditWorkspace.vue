<script lang="ts">
import { isSvgMimeType } from '@/utils/file'
import { adaptImg } from '@/utils/spx'
import { getImageSize, type File } from '@/models/common/file'
import { Backdrop } from '@/models/game/backdrop'
import { Costume } from '@/models/game/costume'

/**
 * Adapts the edited image and computes updated resolution & pivot so the costume or backdrop
 * preserves its display size and alignment on stage.
 */
export async function prepareAppliedImage(target: Costume | Backdrop, image: File) {
  const adaptedImg = await adaptImg(image)
  const [sourceSize, rawSize] = await Promise.all([target.getSize(), getImageSize(adaptedImg)])
  if (sourceSize.width <= 0 || sourceSize.height <= 0 || rawSize.width <= 0 || rawSize.height <= 0) {
    const bitmapResolution = isSvgMimeType(adaptedImg.type) ? 1 : 2
    return {
      img: adaptedImg,
      bitmapResolution,
      pivot: {
        x: rawSize.width / bitmapResolution / 2,
        y: rawSize.height / bitmapResolution / 2
      }
    }
  }
  const bitmapResolution = Math.max(rawSize.width / sourceSize.width, rawSize.height / sourceSize.height)
  const pivot = {
    x: (target.pivot.x / sourceSize.width) * (rawSize.width / bitmapResolution),
    y: (target.pivot.y / sourceSize.height) * (rawSize.height / bitmapResolution)
  }
  return { img: adaptedImg, bitmapResolution, pivot }
}
</script>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ActionException, Cancelled, useMessageHandle } from '@/utils/exception'
import { useI18n } from '@/utils/i18n'
import { useRenderableImageUrl } from '@/utils/img-rendering'
import { useEnsureSignedIn } from '@/utils/user'
import type { ImageEditComment, ImageEditKind } from '@/models/game/gen/image-edit'
import type { Sprite } from '@/models/game/sprite'
import { UIButton, UIIcon, UIImg, UITooltip, useConfirmDialog, useMessage } from '@/components/ui'
import AssetName from '@/components/asset/AssetName.vue'
import GenLoading from '@/components/asset/gen/common/GenLoading.vue'
import GenStateFailed from '@/components/asset/gen/common/GenStateFailed.vue'
import { useEditorCtx } from '../../EditorContextProvider.vue'
import ImageEditComments from './ImageEditComments.vue'
import ImageEditInput from './ImageEditInput.vue'

const props = withDefaults(
  defineProps<{
    resourceType: ImageEditKind
    target: Costume | Backdrop
    sprite?: Sprite | null
  }>(),
  {
    sprite: null
  }
)

const emit = defineEmits<{
  rename: []
}>()

const editorCtx = useEditorCtx()
const { t } = useI18n()
const confirm = useConfirmDialog()
const message = useMessage()
const ensureSignedIn = useEnsureSignedIn()

const commentsOverlayRef = ref<InstanceType<typeof ImageEditComments> | null>(null)
const instruction = ref('')
const comments = ref<ImageEditComment[]>([])
const commenting = ref(false)
const expanded = ref(false)
const applying = ref(false)

const edit = computed(() =>
  props.resourceType === 'costume'
    ? props.sprite?.getCostumeEdit(props.target.id) ?? null
    : editorCtx.project.stage.getBackdropEdit(props.target.id)
)

const phase = computed(() => editorCtx.state.genState.getEditState(props.resourceType, props.target.id))
const media = computed(() => editorCtx.state.genState.getEditMedia(props.resourceType, props.target.id))
const generating = computed(() => phase.value.status === 'running')
const failedPhase = computed(() => (phase.value.status === 'failed' ? phase.value : null))
const busy = computed(() => generating.value || applying.value)

const hasVersions = computed(() => (edit.value?.versions.length ?? 0) > 0)
const canReview = computed(() => hasVersions.value || generating.value || failedPhase.value != null)
const canGoPrevious = computed(() =>
  editorCtx.state.genState.canGoPreviousEditVersion(props.resourceType, props.target.id)
)
const canGoNext = computed(() => editorCtx.state.genState.canGoNextEditVersion(props.resourceType, props.target.id))
const canApply = computed(
  () => !busy.value && edit.value != null && edit.value.versionIndex >= 0 && media.value != null
)

const displayImage = computed<File | null>(() => {
  if (edit.value != null && edit.value.versionIndex >= 0) {
    return media.value ?? props.target.img
  }
  return props.target.img
})

const [imgSrc, imgLoading] = useRenderableImageUrl(() => displayImage.value)

const versionLabel = computed(() => {
  if (failedPhase.value != null) return { en: 'Generation failed', zh: '生成失败' }
  if (generating.value) return { en: 'Generating...', zh: '生成中...' }
  if (edit.value == null || edit.value.versionIndex < 0) return { en: 'Original', zh: '原版' }
  return { en: `Version ${edit.value.versionIndex + 1}`, zh: `第 ${edit.value.versionIndex + 1} 版` }
})

const backToPreviousVersion = computed(() => (canGoPrevious.value ? handlePreviousVersion : null))

watch(
  () => [props.resourceType, props.target.id] as const,
  () => {
    const currentEdit = edit.value
    const currentVersion = currentEdit?.currentVersion ?? null
    instruction.value = currentVersion?.instruction ?? ''
    comments.value = []
    commenting.value = false
    expanded.value = canReview.value
  },
  { immediate: true }
)

watch(canReview, (reviewing) => {
  if (reviewing) expanded.value = true
})

function syncDraftToCurrentVersion() {
  const currentEdit = edit.value
  if (currentEdit == null) {
    comments.value = []
    commenting.value = false
    return
  }
  if (currentEdit.versionIndex < 0) {
    const first = currentEdit.versions[0] ?? null
    instruction.value = first?.instruction ?? ''
    comments.value = first != null ? first.comments.map((c) => ({ ...c })) : []
    commenting.value = comments.value.length > 0
    return
  }
  const currentVersion = currentEdit.currentVersion
  instruction.value = currentVersion?.instruction ?? ''
  comments.value = []
  commenting.value = false
}

function handlePreviousVersion() {
  const prevIndex = edit.value?.versionIndex ?? -1
  editorCtx.state.genState.previousEditVersion(props.resourceType, props.target.id)
  if ((edit.value?.versionIndex ?? -1) !== prevIndex) syncDraftToCurrentVersion()
}

function handleNextVersion() {
  const prevIndex = edit.value?.versionIndex ?? -1
  editorCtx.state.genState.nextEditVersion(props.resourceType, props.target.id)
  if ((edit.value?.versionIndex ?? -1) !== prevIndex) syncDraftToCurrentVersion()
}

function handleSelectComment(comment: ImageEditComment) {
  commenting.value = true
  commentsOverlayRef.value?.open(comment)
}

function assertTargetActive(kind: ImageEditKind, targetId: string, spriteId: string | null) {
  if (kind === 'backdrop') {
    if (!editorCtx.project.stage.backdrops.some((b) => b.id === targetId)) {
      throw new Cancelled('Backdrop removed')
    }
    return
  }
  const liveSprite = spriteId == null ? null : editorCtx.project.sprites.find((s) => s.id === spriteId)
  if (liveSprite == null || !liveSprite.costumes.some((c) => c.id === targetId)) {
    throw new Cancelled('Costume removed')
  }
}

const handleSubmit = useMessageHandle(async () => {
  const kind = props.resourceType
  const target = props.target
  const sprite = props.sprite
  const spriteId = sprite?.id ?? null
  const currentInstruction = instruction.value
  const currentComments = comments.value.map((c) => ({ ...c }))
  if (currentInstruction.trim() === '' && currentComments.length === 0) return

  await ensureSignedIn()
  if (props.resourceType !== kind || props.target.id !== target.id) return

  const action = {
    name:
      kind === 'backdrop'
        ? { en: `Edit backdrop ${target.name}`, zh: `修改背景 ${target.name}` }
        : { en: `Edit costume ${target.name}`, zh: `修改造型 ${target.name}` }
  }
  const runCommit = (commit: () => void) =>
    editorCtx.state.history.doAction(action, commit, () => assertTargetActive(kind, target.id, spriteId))

  try {
    if (kind === 'costume') {
      if (sprite == null || !(target instanceof Costume)) throw new Error('Costume and sprite expected')
      await editorCtx.state.genState.startCostumeEdit(
        sprite,
        target,
        { instruction: currentInstruction, comments: currentComments },
        runCommit
      )
    } else {
      if (!(target instanceof Backdrop)) throw new Error('Backdrop expected')
      await editorCtx.state.genState.startBackdropEdit(
        target,
        { instruction: currentInstruction, comments: currentComments },
        runCommit
      )
    }
    if (props.target.id === target.id) {
      comments.value = []
      commenting.value = false
    }
  } catch (err) {
    // `failedPhase` already renders an inline cover error with Back.
    if (err instanceof Cancelled || editorCtx.state.genState.getEditState(kind, target.id).status === 'failed') return
    throw new ActionException(
      err,
      kind === 'backdrop'
        ? { en: 'Failed to edit backdrop', zh: '修改背景失败' }
        : { en: 'Failed to edit costume', zh: '修改造型失败' }
    )
  }
}).fn

const handleApply = useMessageHandle(async () => {
  const kind = props.resourceType
  const target = props.target
  const sprite = props.sprite
  const spriteId = sprite?.id ?? null
  const image = media.value
  if (image == null) return

  applying.value = true
  try {
    // Measure outside the history lock so undo stays responsive while the image loads.
    const applied = await prepareAppliedImage(target, image)
    const action = {
      name:
        kind === 'backdrop'
          ? { en: `Apply backdrop edit ${target.name}`, zh: `采用背景修改 ${target.name}` }
          : { en: `Apply costume edit ${target.name}`, zh: `采用造型修改 ${target.name}` }
    }
    await editorCtx.state.history.doAction(
      action,
      () => {
        target.setImg(applied.img)
        target.setBitmapResolution(applied.bitmapResolution)
        target.setPivot(applied.pivot)
        if (kind === 'costume') {
          const liveSprite = editorCtx.project.sprites.find((s) => s.id === spriteId)
          liveSprite?.removeCostumeEdit(target.id)
        } else {
          editorCtx.project.stage.removeBackdropEdit(target.id)
        }
      },
      () => assertTargetActive(kind, target.id, spriteId)
    )
    if (props.target.id === target.id) {
      instruction.value = ''
      comments.value = []
      commenting.value = false
      expanded.value = false
    }
    message.success(
      t(
        kind === 'backdrop' ? { en: 'Backdrop applied', zh: '背景已采用' } : { en: 'Costume applied', zh: '造型已采用' }
      )
    )
  } catch (err) {
    if (err instanceof Cancelled) return
    throw new ActionException(
      err,
      kind === 'backdrop'
        ? { en: 'Failed to apply backdrop', zh: '采用背景失败' }
        : { en: 'Failed to apply costume', zh: '采用造型失败' }
    )
  } finally {
    applying.value = false
  }
}).fn

const handleDiscard = useMessageHandle(async () => {
  const kind = props.resourceType
  const target = props.target
  const spriteId = props.sprite?.id ?? null

  await confirm({
    type: 'warning',
    title: t({ en: 'Discard changes?', zh: '放弃修改？' }),
    content: t({
      en: `Restore "${target.name}" to how it was before editing. You won't be able to redo these changes.`,
      zh: `将“${target.name}”恢复到本轮修改前，本轮修改将无法重做。`
    }),
    cancelText: t({ en: 'Cancel', zh: '取消' }),
    confirmText: t({ en: 'Discard changes', zh: '放弃修改' })
  })

  const action = {
    name:
      kind === 'backdrop'
        ? { en: `Discard backdrop edit ${target.name}`, zh: `放弃背景修改 ${target.name}` }
        : { en: `Discard costume edit ${target.name}`, zh: `放弃造型修改 ${target.name}` }
  }
  await editorCtx.state.history.doAction(
    action,
    () => {
      void editorCtx.state.genState.cancelEdit(kind, target.id)
      if (kind === 'costume') {
        const liveSprite = editorCtx.project.sprites.find((s) => s.id === spriteId)
        liveSprite?.removeCostumeEdit(target.id)
      } else {
        editorCtx.project.stage.removeBackdropEdit(target.id)
      }
    },
    () => assertTargetActive(kind, target.id, spriteId)
  )

  if (props.target.id === target.id) {
    instruction.value = ''
    comments.value = []
    commenting.value = false
    expanded.value = false
  }
}).fn
</script>

<template>
  <main
    v-radar="{
      name: 'item-detail',
      desc: `Detail view of the selected item \u0022${target.name}\u0022`,
      attrs: { name: target.name }
    }"
    class="relative flex min-h-0 min-w-0 flex-[1_1_0] flex-col gap-3 rounded-br-lg bg-grey-200 px-5 pt-4 pb-4"
  >
    <div class="flex h-8 w-full flex-none items-center justify-between gap-4">
      <template v-if="canReview">
        <div
          v-radar="{ name: 'image-edit-history', desc: 'Review versions of the current edit' }"
          role="group"
          class="flex items-center gap-2"
        >
          <UITooltip>
            {{ $t({ en: 'Previous version', zh: '上一版' }) }}
            <template #trigger>
              <UIButton
                v-radar="{ name: 'previous-version', desc: 'Show the previous version' }"
                type="white"
                shape="square"
                size="medium"
                class="flex-none"
                :disabled="busy || !canGoPrevious"
                @click="handlePreviousVersion"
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
                v-radar="{ name: 'next-version', desc: 'Show the next version' }"
                type="white"
                shape="square"
                size="medium"
                class="flex-none"
                :disabled="busy || !canGoNext"
                @click="handleNextVersion"
              >
                <template #icon><UIIcon type="angleLeft" class="size-4 rotate-180" /></template>
              </UIButton>
            </template>
          </UITooltip>
        </div>
        <div class="flex items-center gap-2">
          <UIButton
            v-radar="{ name: 'discard-edit', desc: 'Discard unapplied changes' }"
            type="white"
            size="medium"
            class="flex-none border-transparent! bg-transparent"
            :disabled="busy || !hasVersions"
            @click="handleDiscard"
          >
            {{ $t({ en: 'Discard', zh: '放弃' }) }}
          </UIButton>
          <UIButton
            v-radar="{ name: 'apply-edit', desc: 'Apply this edited version' }"
            type="primary"
            size="medium"
            :disabled="!canApply"
            :loading="applying"
            @click="handleApply"
          >
            {{ $t({ en: 'Apply', zh: '采用' }) }}
          </UIButton>
        </div>
      </template>
      <h4 v-else class="flex w-full items-center justify-center gap-1">
        <AssetName>{{ target.name }}</AssetName>
        <UIIcon
          v-radar="{ name: 'rename-button', desc: 'Click to rename the selected item' }"
          class="cursor-pointer text-grey-900 transition-colors hover:text-grey-800 active:text-grey-1000"
          :title="$t({ en: 'Rename', zh: '重命名' })"
          type="edit"
          @click="emit('rename')"
        />
      </h4>
    </div>

    <div
      class="relative mx-auto mb-[152px] flex min-h-0 w-full max-w-160 flex-[1_1_0] items-center justify-center overflow-hidden rounded-sm"
    >
      <GenStateFailed v-if="failedPhase != null" :state-failed="failedPhase" :back="backToPreviousVersion" />
      <template v-else>
        <UIImg class="h-full w-full" :src="imgSrc" :loading="imgLoading" />
        <ImageEditComments
          ref="commentsOverlayRef"
          v-model:comments="comments"
          :image="displayImage"
          :visible="expanded && commenting && !busy"
        />
        <GenLoading cover :visible="generating">
          {{
            $t(
              resourceType === 'backdrop'
                ? { en: 'Editing backdrop...', zh: '正在修改背景...' }
                : { en: 'Editing costume...', zh: '正在修改造型...' }
            )
          }}
        </GenLoading>
        <GenLoading v-if="applying" cover>
          {{
            $t(
              resourceType === 'backdrop'
                ? { en: 'Saving backdrop...', zh: '正在保存背景...' }
                : { en: 'Saving costume...', zh: '正在保存造型...' }
            )
          }}
        </GenLoading>
      </template>
    </div>

    <div class="pointer-events-none absolute inset-x-5 bottom-4 z-30 flex justify-center">
      <ImageEditInput
        v-model:instruction="instruction"
        v-model:comments="comments"
        v-model:commenting="commenting"
        v-model:expanded="expanded"
        class="pointer-events-auto"
        :resource-type="resourceType"
        :busy="busy"
        :generating="generating"
        :can-review="canReview"
        @select-comment="handleSelectComment"
        @submit="handleSubmit"
      />
    </div>
  </main>
</template>
