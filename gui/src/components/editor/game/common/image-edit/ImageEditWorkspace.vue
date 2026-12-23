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
import { Phase } from '@/models/game/gen/common'
import type { ImageEditComment } from '@/models/game/gen/image-edit'
import { UIError, UIImg, useConfirmDialog, useMessage } from '@/components/ui'
import GenLoading from '@/components/asset/gen/common/GenLoading.vue'
import GenStateFailed from '@/components/asset/gen/common/GenStateFailed.vue'
import { useEditorCtx } from '../../EditorContextProvider.vue'
import { normalizePhaseState } from '../../gen'
import EditorItemDetail from '../EditorItemDetail.vue'
import VersionBar from '../VersionBar.vue'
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
        applyName: { en: 'apply backdrop', zh: '采用背景' },
        editAction: (name: string) => ({ en: `Edit backdrop ${name}`, zh: `修改背景 ${name}` }),
        applyAction: (name: string) => ({ en: `Apply backdrop edit ${name}`, zh: `采用背景修改 ${name}` }),
        discardAction: (name: string) => ({ en: `Discard backdrop edit ${name}`, zh: `放弃背景修改 ${name}` })
      }
    : {
        editing: { en: 'Editing costume...', zh: '正在修改造型...' },
        saving: { en: 'Saving costume...', zh: '正在保存造型...' },
        applied: { en: 'Costume applied', zh: '造型已采用' },
        editFailed: { en: 'Failed to edit costume', zh: '修改造型失败' },
        applyName: { en: 'apply costume', zh: '采用造型' },
        editAction: (name: string) => ({ en: `Edit costume ${name}`, zh: `修改造型 ${name}` }),
        applyAction: (name: string) => ({ en: `Apply costume edit ${name}`, zh: `采用造型修改 ${name}` }),
        discardAction: (name: string) => ({ en: `Discard costume edit ${name}`, zh: `放弃造型修改 ${name}` })
      }

const commentsOverlayRef = ref<InstanceType<typeof ImageEditComments> | null>(null)
const instruction = ref('')
const comments = ref<ImageEditComment[]>([])
const commenting = ref(false)
const expanded = ref(false)
const applyPhase = new Phase<void>(copy.applyName)

const edit = computed(() => props.target.edit)
const phase = computed(() => editorCtx.state.genState.getEditState(props.target))
const versionState = computed(() => editorCtx.state.genState.getEditVersionState(props.target))
const media = computed(() => editorCtx.state.genState.getEditMedia(props.target))
const generating = computed(() => phase.value.status === 'running')
const failedPhase = computed(() => (phase.value.status === 'failed' ? phase.value : null))
const applyState = computed(() => normalizePhaseState(applyPhase.state))
const applying = computed(() => applyState.value.status === 'running')
const failedApply = computed(() => (applyState.value.status === 'failed' ? applyState.value : null))
// After a reload the viewed draft is probed first; until then neither it nor the original should show.
const loadingDraft = computed(() => edit.value?.current != null && versionState.value.status === 'initial')
const busy = computed(() => generating.value || applying.value || loadingDraft.value)

const hasSession = computed(() => edit.value != null || generating.value || failedPhase.value != null)
const canGoPrevious = computed(() => editorCtx.state.genState.canGoPreviousEditVersion(props.target))
const canGoNext = computed(() => editorCtx.state.genState.canGoNextEditVersion(props.target))
const canApply = computed(() => !busy.value && media.value != null)

const displayImage = computed(() => (loadingDraft.value ? null : media.value ?? props.target.img))
const [imgSrc, imgLoading] = useRenderableImageUrl(() => displayImage.value)

const backToPreviousVersion = computed(() => (canGoPrevious.value ? handlePreviousVersion : null))

// The input shows a draft's instructions only while it is generating or has failed; once finished they are part of
// the image, so the input starts empty for the next change.
watch(
  [() => edit.value?.current?.taskId ?? null, () => versionState.value.status],
  ([taskId, status]) => {
    applyPhase.reset()
    const version = status === 'running' || status === 'failed' ? edit.value?.current ?? null : null
    instruction.value = version?.instruction ?? ''
    comments.value = version?.comments.map((c) => ({ ...c })) ?? []
    commenting.value = comments.value.length > 0
    if (taskId == null) expanded.value = false
  },
  { immediate: true }
)

watch(
  hasSession,
  (active) => {
    if (active) expanded.value = true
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
  applyPhase.reset()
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

  try {
    await applyPhase.run(async () => {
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
    })
  } catch {
    // `applyPhase` renders the failure inline with Retry and Back.
    return
  }
  message.success(t(copy.applied))
}).fn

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
  <EditorItemDetail :name="target.name" class="relative min-h-0 pb-4!" @rename="emit('rename')">
    <template v-if="edit != null" #header>
      <!-- The bar is taller than the name row; the negative margin keeps the preview from shifting when drafts appear. -->
      <VersionBar
        style="margin-block: -5px"
        :status="phase.status"
        :version="media == null && !loadingDraft ? null : edit.index + 1"
        :can-previous="!busy && canGoPrevious"
        :can-next="!busy && canGoNext"
        :can-discard="!busy"
        :can-apply="canApply"
        :applying="applying"
        @previous="handlePreviousVersion"
        @next="handleNextVersion"
        @discard="handleDiscard"
        @apply="handleApply"
      />
    </template>

    <div
      class="relative mx-auto mb-[152px] flex min-h-0 w-full max-w-160 flex-[1_1_0] items-center justify-center overflow-hidden rounded-sm"
    >
      <GenStateFailed v-if="failedPhase != null" :state-failed="failedPhase" :back="backToPreviousVersion" />
      <template v-else>
        <UIImg
          class="h-full w-full"
          :class="media != null && 'bg-white'"
          :src="imgSrc"
          :loading="imgLoading || loadingDraft"
        />
        <div
          v-if="media != null"
          aria-hidden="true"
          class="pointer-events-none absolute inset-0 rounded-sm border border-grey-400"
        ></div>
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
        <UIError v-else-if="failedApply != null" cover :retry="handleApply" :back="() => applyPhase.reset()">
          {{ $t(failedApply.error.userMessage) }}
        </UIError>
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
        :has-session="hasSession"
        :submit-type="media != null ? 'secondary' : 'primary'"
        @select-comment="handleSelectComment"
        @submit="handleSubmit"
      />
    </div>
  </EditorItemDetail>
</template>
