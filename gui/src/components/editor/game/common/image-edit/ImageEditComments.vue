<script lang="ts">
const vAutofocus = {
  mounted: (el: HTMLInputElement | HTMLTextAreaElement) => requestAnimationFrame(() => el.focus())
}
</script>

<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue'
import { nanoid } from 'nanoid'
import { useContentSize } from '@/utils/dom'
import { useRenderableImage } from '@/utils/img-rendering'
import { getStringLengthInCodePoints } from '@/utils/utils'
import type { File } from '@/models/common/file'
import { maxImageEditPointLength, maxImageEditPoints, type ImageEditComment } from '@/models/game/gen/image-edit'
import { UIButton, UIDropdown, UIIcon } from '@/components/ui'

const props = defineProps<{
  image: File | null
  comments: ImageEditComment[]
  visible: boolean
}>()

const emit = defineEmits<{
  'update:comments': [ImageEditComment[]]
}>()

const container = ref<HTMLElement | null>(null)
const size = useContentSize(container)
const [renderedImage] = useRenderableImage(() => props.image)

const area = computed(() => {
  const box = size.value
  const img = renderedImage.value
  if (box == null || img == null || img.naturalWidth <= 0 || img.naturalHeight <= 0) return null
  const scale = Math.min(box.width / img.naturalWidth, box.height / img.naturalHeight)
  const width = img.naturalWidth * scale
  const height = img.naturalHeight * scale
  return {
    left: (box.width - width) / 2,
    top: (box.height - height) / 2,
    width,
    height
  }
})

const areaStyle = computed(() => {
  if (area.value == null) return undefined
  return {
    left: `${area.value.left}px`,
    top: `${area.value.top}px`,
    width: `${area.value.width}px`,
    height: `${area.value.height}px`
  }
})

const draft = ref<ImageEditComment | null>(null)
const canvas = ref<HTMLButtonElement | null>(null)
const hintId = useId()
const atLimit = computed(() => props.comments.length >= maxImageEditPoints)
const showHint = computed(() => (props.comments.length === 0 || atLimit.value) && draft.value == null)
const markerButtons = new Map<string, HTMLButtonElement>()
const editingIndex = computed(() => props.comments.findIndex((comment) => comment.id === draft.value?.id))
const isNew = computed(() => editingIndex.value === -1)
const draftNumber = computed(() => (isNew.value ? props.comments.length + 1 : editingIndex.value + 1))
const draftLength = computed(() => getStringLengthInCodePoints(draft.value?.content.trim() ?? ''))
const canSave = computed(
  () => draftLength.value > 0 && draftLength.value <= maxImageEditPointLength && !(isNew.value && atLimit.value)
)

watch(
  [canvas, () => props.visible],
  ([el, visible]) => {
    if (visible && showHint.value) el?.focus({ preventScroll: true })
  },
  { flush: 'post' }
)

watch([() => props.image, () => props.visible], ([image, visible], [previousImage]) => {
  if (image !== previousImage || !visible) draft.value = null
})

function open(comment: ImageEditComment) {
  draft.value = { ...comment }
}

defineExpose({ open })

function add(event: MouseEvent) {
  const target = event.currentTarget as HTMLButtonElement
  const rect = target.getBoundingClientRect()
  if (rect.width === 0 || rect.height === 0) return
  open({
    id: nanoid(),
    x: event.detail === 0 ? 0.5 : Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)),
    y: event.detail === 0 ? 0.5 : Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)),
    content: ''
  })
}

async function close(restoreFocus = false) {
  const id = draft.value?.id ?? null
  draft.value = null
  if (!restoreFocus) return
  // Wait for the closed marker button to become visible again before restoring focus.
  await nextTick()
  const target = (id != null ? markerButtons.get(id) : null) ?? canvas.value
  target?.focus({ preventScroll: true })
}

function save() {
  if (draft.value == null || !canSave.value) return
  const comment: ImageEditComment = { ...draft.value, content: draft.value.content.trim() }
  const next = isNew.value
    ? [...props.comments, comment]
    : props.comments.map((item) => (item.id === comment.id ? comment : item))
  emit('update:comments', next)
  void close(true)
}

function remove() {
  emit(
    'update:comments',
    props.comments.filter((comment) => comment.id !== draft.value?.id)
  )
  void close(true)
}

function markerPosition(comment: ImageEditComment) {
  return { left: `${comment.x * 100}%`, top: `${comment.y * 100}%` }
}
</script>

<template>
  <div v-show="visible" ref="container" class="pointer-events-none absolute inset-0">
    <div v-if="area != null" class="absolute" :style="areaStyle">
      <button
        ref="canvas"
        v-radar="{ name: 'local-edit-canvas', desc: 'Click a point in the image to describe a local edit' }"
        type="button"
        class="pointer-events-auto absolute inset-0 h-full w-full enabled:cursor-crosshair border-none bg-transparent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-main"
        :disabled="atLimit"
        :aria-describedby="showHint ? hintId : undefined"
        @click="add"
      ></button>
      <button
        v-for="(comment, index) in comments"
        v-show="draft?.id !== comment.id"
        :key="comment.id"
        :ref="
          (el) => {
            if (el != null) markerButtons.set(comment.id, el as HTMLButtonElement)
            else markerButtons.delete(comment.id)
          }
        "
        v-radar="{
          name: 'local-edit-marker',
          desc: 'Update the edit instruction at this point',
          attrs: { index: String(index + 1) }
        }"
        type="button"
        class="pointer-events-auto absolute flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border-2 border-grey-100 bg-primary-main text-sm font-medium text-grey-100 shadow-sm hover:bg-primary-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-main"
        :style="markerPosition(comment)"
        :title="comment.content"
        :aria-expanded="false"
        @click.stop="open(comment)"
      >
        {{ index + 1 }}
      </button>
      <UIDropdown
        v-if="draft != null"
        :key="draft.id"
        trigger="manual"
        placement="right"
        :offset="{ x: 8, y: 0 }"
        :class="['border border-border', isNew ? 'rounded-full' : 'rounded-lg']"
        :visible="visible"
        @update:visible="
          (nextVisible) => {
            if (!nextVisible) void close()
          }
        "
      >
        <template #trigger>
          <button
            v-radar="{
              name: 'local-edit-active-marker',
              desc: 'Close the edit instruction at this point',
              attrs: { index: String(draftNumber) }
            }"
            type="button"
            class="pointer-events-auto absolute flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border-2 border-grey-100 bg-primary-main text-sm font-medium text-grey-100 shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-main"
            :style="markerPosition(draft)"
            :aria-expanded="true"
            @click.stop="void close(true)"
          >
            {{ draftNumber }}
          </button>
        </template>
        <form
          v-radar="{ name: 'local-edit-form', desc: 'Describe the edit at this point' }"
          class="pointer-events-auto w-72 max-w-[calc(100vw-32px)]"
          :class="isNew ? 'flex items-center gap-2 p-1.5' : 'flex flex-col gap-3 p-3'"
          @submit.prevent="save"
          @keydown.esc.stop.prevent="void close(true)"
          @keydown.ctrl.enter.prevent="save"
          @keydown.meta.enter.prevent="save"
        >
          <input
            v-if="isNew"
            v-model="draft.content"
            v-radar="{ name: 'local-edit-instruction', desc: 'Describe the change at the selected point' }"
            v-autofocus
            class="h-8 min-w-0 flex-1 border-none bg-transparent px-2.5 font-main text-sm text-text outline-none placeholder:text-hint-2"
            :placeholder="$t({ en: 'Describe the change here', zh: '描述这里的修改' })"
            @keydown.enter="($event as KeyboardEvent).isComposing && $event.preventDefault()"
          />
          <textarea
            v-else
            v-model="draft.content"
            v-radar="{ name: 'local-edit-instruction', desc: 'Describe the change at the selected point' }"
            v-autofocus
            class="block h-16 w-full resize-none border-none bg-transparent p-0 font-main text-sm text-text outline-none placeholder:text-hint-2"
            :placeholder="$t({ en: 'Describe the change here', zh: '描述这里的修改' })"
          ></textarea>
          <span v-if="draftLength > maxImageEditPointLength" role="alert" class="text-sm text-danger-main tabular-nums">
            {{ draftLength }}/{{ maxImageEditPointLength }}
          </span>
          <UIButton
            v-if="isNew"
            v-radar="{ name: 'confirm-local-edit', desc: 'Save this instruction without generating an image' }"
            type="primary"
            shape="circle"
            html-type="submit"
            class="flex-none"
            :disabled="!canSave"
            :title="$t({ en: 'Done', zh: '确认' })"
          >
            <UIIcon type="check" class="h-4 w-4" />
          </UIButton>
          <div v-else class="flex items-center gap-2">
            <UIButton
              v-radar="{ name: 'remove-local-edit', desc: 'Remove this instruction without changing the image' }"
              type="white"
              shape="square"
              class="mr-auto border-transparent!"
              :title="$t({ en: 'Remove instruction', zh: '移除这条指令' })"
              @click="remove()"
            >
              <UIIcon type="trash" class="h-4 w-4" />
            </UIButton>
            <UIButton
              v-radar="{ name: 'cancel-local-edit', desc: 'Keep the saved instruction' }"
              type="white"
              class="border-transparent!"
              @click="void close(true)"
            >
              {{ $t({ en: 'Cancel', zh: '取消' }) }}
            </UIButton>
            <UIButton
              v-radar="{ name: 'save-local-edit', desc: 'Save this instruction without generating an image' }"
              type="primary"
              html-type="submit"
              :disabled="!canSave"
            >
              {{ $t({ en: 'Save', zh: '保存' }) }}
            </UIButton>
          </div>
        </form>
      </UIDropdown>
    </div>
    <div
      v-if="showHint"
      class="absolute inset-x-0 flex justify-center"
      :class="area == null ? 'bottom-3' : null"
      :style="area != null ? { top: `${area.top + 12}px` } : undefined"
    >
      <span :id="hintId" role="status" class="rounded-md bg-grey-100 px-3 py-2 text-sm text-text shadow-sm">
        {{
          $t(
            atLimit
              ? {
                  en: `You can add up to ${maxImageEditPoints} local edits.`,
                  zh: `最多可以添加 ${maxImageEditPoints} 处局部修改。`
                }
              : { en: 'Click where you want to make a change', zh: '点击图片中想修改的位置' }
          )
        }}
      </span>
    </div>
  </div>
</template>
