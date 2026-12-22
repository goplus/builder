<script lang="ts">
import { adaptImg } from '@/utils/spx'
import { getImageSize, type File } from '@/models/common/file'
import { Backdrop } from '@/models/game/backdrop'
import type { Costume } from '@/models/game/costume'

/** Adapts an edited image so the costume or backdrop keeps its display size and alignment on stage. */
async function prepareAppliedImage(target: Costume | Backdrop, image: File) {
  const img = await adaptImg(image)
  const [sourceSize, rawSize] = await Promise.all([target.getSize(), getImageSize(img)])
  // A dimensionless SVG has no display size to keep, so treat the result like a newly added image.
  if (sourceSize.width === 0 || sourceSize.height === 0) {
    return { img, bitmapResolution: 2, pivot: { x: rawSize.width / 4, y: rawSize.height / 4 } }
  }
  const bitmapResolution = Math.max(rawSize.width / sourceSize.width, rawSize.height / sourceSize.height)
  const pivot = {
    x: (target.pivot.x / sourceSize.width) * (rawSize.width / bitmapResolution),
    y: (target.pivot.y / sourceSize.height) * (rawSize.height / bitmapResolution)
  }
  return { img, bitmapResolution, pivot }
}
</script>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Cancelled, useMessageHandle } from '@/utils/exception'
import { useI18n } from '@/utils/i18n'
import { useRenderableImageUrl } from '@/utils/img-rendering'
import { useEnsureSignedIn } from '@/utils/user'
import type { ImageEditComment } from '@/models/game/gen/image-edit'
import { UIButton, UIIcon, UIImg, UITooltip, useConfirmDialog, useMessage } from '@/components/ui'
import AssetName from '@/components/asset/AssetName.vue'
import GenLoading from '@/components/asset/gen/common/GenLoading.vue'
import GenStateFailed from '@/components/asset/gen/common/GenStateFailed.vue'
import { useEditorCtx } from '../../EditorContextProvider.vue'
import ImageEditComments from './ImageEditComments.vue'
import ImageEditInput from './ImageEditInput.vue'

/** The parent keys this component by target id, so all local state belongs to one costume or backdrop. */
const props = defineProps<{
  target: Costume | Backdrop
}>()

const emit = defineEmits<{
  rename: []
}>()

const editorCtx = useEditorCtx()
const { t } = useI18n()
const confirm = useConfirmDialog()
const message = useMessage()
const ensureSignedIn = useEnsureSignedIn()

const kind = props.target instanceof Backdrop ? 'backdrop' : 'costume'
const copy =
  kind === 'backdrop'
    ? {
        editing: { en: 'Editing backdrop...', zh: '正在修改背景...' },
        saving: { en: 'Saving backdrop...', zh: '正在保存背景...' },
        applied: { en: 'Backdrop applied', zh: '背景已采用' },
        editFailed: { en: 'Failed to edit backdrop', zh: '修改背景失败' },
        applyFailed: { en: 'Failed to apply backdrop', zh: '采用背景失败' },
        editAction: (name: string) => ({ en: `Edit backdrop ${name}`, zh: `修改背景 ${name}` }),
        applyAction: (name: string) => ({ en: `Apply backdrop edit ${name}`, zh: `采用背景修改 ${name}` }),
        discardAction: (name: string) => ({ en: `Discard backdrop edit ${name}`, zh: `放弃背景修改 ${name}` })
      }
    : {
        editing: { en: 'Editing costume...', zh: '正在修改造型...' },
        saving: { en: 'Saving costume...', zh: '正在保存造型...' },
        applied: { en: 'Costume applied', zh: '造型已采用' },
        editFailed: { en: 'Failed to edit costume', zh: '修改造型失败' },
        applyFailed: { en: 'Failed to apply costume', zh: '采用造型失败' },
        editAction: (name: string) => ({ en: `Edit costume ${name}`, zh: `修改造型 ${name}` }),
        applyAction: (name: string) => ({ en: `Apply costume edit ${name}`, zh: `采用造型修改 ${name}` }),
        discardAction: (name: string) => ({ en: `Discard costume edit ${name}`, zh: `放弃造型修改 ${name}` })
      }

const commentsOverlayRef = ref<InstanceType<typeof ImageEditComments> | null>(null)
const instruction = ref('')
const comments = ref<ImageEditComment[]>([])
const commenting = ref(false)
const expanded = ref(false)
const applying = ref(false)

const edit = computed(() => props.target.edit)
const phase = computed(() => editorCtx.state.genState.getEditState(props.target))
const versionState = computed(() => editorCtx.state.genState.getEditVersionState(props.target))
const media = computed(() => editorCtx.state.genState.getEditMedia(props.target))
const generating = computed(() => phase.value.status === 'running')
const failedPhase = computed(() => (phase.value.status === 'failed' ? phase.value : null))
// After a reload the viewed draft is probed first; until then neither it nor the original should show.
const loadingDraft = computed(() => edit.value?.current != null && versionState.value.status === 'initial')
const busy = computed(() => generating.value || applying.value || loadingDraft.value)

const canReview = computed(() => edit.value != null || generating.value || failedPhase.value != null)
const canGoPrevious = computed(() => editorCtx.state.genState.canGoPreviousEditVersion(props.target))
const canGoNext = computed(() => editorCtx.state.genState.canGoNextEditVersion(props.target))
const canApply = computed(() => !busy.value && media.value != null)

const displayImage = computed(() => (loadingDraft.value ? null : media.value ?? props.target.img))
const [imgSrc, imgLoading] = useRenderableImageUrl(() => displayImage.value)

const versionLabel = computed(() => {
  if (failedPhase.value != null) return { en: 'Generation failed', zh: '生成失败' }
  if (generating.value) return { en: 'Generating...', zh: '生成中...' }
  const number = (edit.value?.index ?? 0) + 1
  return { en: `Version ${number}`, zh: `第 ${number} 版` }
})

const backToPreviousVersion = computed(() => (canGoPrevious.value ? handlePreviousVersion : null))

// The input mirrors the viewed draft. Point instructions come back only when its generation failed,
// otherwise they are already part of the image.
watch(
  [() => edit.value?.current?.taskId ?? null, () => versionState.value.status === 'failed'],
  ([taskId, failed]) => {
    const version = edit.value?.current ?? null
    instruction.value = version?.instruction ?? ''
    comments.value = failed && version != null ? version.comments.map((c) => ({ ...c })) : []
    commenting.value = comments.value.length > 0
    if (taskId == null) expanded.value = false
  },
  { immediate: true }
)

watch(
  canReview,
  (reviewing) => {
    if (reviewing) expanded.value = true
  },
  { immediate: true }
)

function handlePreviousVersion() {
  editorCtx.state.genState.previousEditVersion(props.target)
}

function handleNextVersion() {
  editorCtx.state.genState.nextEditVersion(props.target)
}

function handleSelectComment(comment: ImageEditComment) {
  commenting.value = true
  commentsOverlayRef.value?.open(comment)
}

/** Undo and redo replace model objects; skip the action rather than write to a detached one. */
function assertStillCurrent(target: Costume | Backdrop) {
  if (editorCtx.state.genState.findEditTarget(target.id) !== target) throw new Cancelled('edit target changed')
}

const handleSubmit = useMessageHandle(async () => {
  const input = { instruction: instruction.value, comments: comments.value.map((c) => ({ ...c })) }
  if (input.instruction.trim() === '' && input.comments.length === 0) return

  await ensureSignedIn()
  const action = { name: copy.editAction(props.target.name) }
  try {
    await editorCtx.state.genState.startEdit(props.target, input, (commit, validate) =>
      editorCtx.state.history.doAction(action, commit, validate)
    )
  } catch (err) {
    // `failedPhase` already renders an inline cover error with Back.
    if (editorCtx.state.genState.getEditState(props.target).status !== 'failed') throw err
  }
}, copy.editFailed).fn

const handleApply = useMessageHandle(async () => {
  const target = props.target
  const image = media.value
  if (image == null) return

  applying.value = true
  try {
    // Measure outside the history lock so undo stays responsive while the image loads.
    const applied = await prepareAppliedImage(target, image)
    await editorCtx.state.history.doAction(
      { name: copy.applyAction(target.name) },
      () => {
        target.setImg(applied.img)
        target.setBitmapResolution(applied.bitmapResolution)
        target.setPivot(applied.pivot)
        target.setEdit(null)
      },
      () => assertStillCurrent(target)
    )
    message.success(t(copy.applied))
  } finally {
    applying.value = false
  }
}, copy.applyFailed).fn

const handleDiscard = useMessageHandle(async () => {
  const target = props.target
  await confirm({
    type: 'warning',
    title: t({ en: 'Discard changes?', zh: '放弃修改？' }),
    content: t({
      en: `"${target.name}" will stay as it is. The generated versions will be removed.`,
      zh: `“${target.name}”保持原样，已生成的版本会被移除。`
    }),
    cancelText: t({ en: 'Cancel', zh: '取消' }),
    confirmText: t({ en: 'Discard changes', zh: '放弃修改' })
  })
  await editorCtx.state.history.doAction(
    { name: copy.discardAction(target.name) },
    () => {
      void editorCtx.state.genState.cancelEdit(target)
      target.setEdit(null)
    },
    () => assertStillCurrent(target)
  )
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
            :disabled="busy || edit == null"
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
        <UIImg class="h-full w-full" :src="imgSrc" :loading="imgLoading || loadingDraft" />
        <ImageEditComments
          ref="commentsOverlayRef"
          v-model:comments="comments"
          :image="displayImage"
          :visible="expanded && commenting && !busy"
        />
        <GenLoading cover :visible="generating">
          {{ $t(copy.editing) }}
        </GenLoading>
        <GenLoading v-if="applying" cover>
          {{ $t(copy.saving) }}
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
        :resource-type="kind"
        :busy="busy"
        :generating="generating"
        :can-review="canReview"
        @select-comment="handleSelectComment"
        @submit="handleSubmit"
      />
    </div>
  </main>
</template>
