<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue'
import { getCleanupSignal } from '@/utils/disposable'
import { useContentSize } from '@/utils/dom'
import { getStringLengthInCodePoints } from '@/utils/utils'
import { maxImageEditInstructionLength, type ImageEditComment } from '@/models/game/gen/image-edit'
import { UIButton, UIDropdown, UIIcon } from '@/components/ui'
import SettingsInput from '@/components/asset/gen/common/SettingsInput.vue'

const props = defineProps<{
  resourceType: 'costume' | 'backdrop'
  instruction: string
  comments: ImageEditComment[]
  commenting: boolean
  expanded: boolean
  busy: boolean
  generating: boolean
  /** Whether there are drafts or an attempt in progress, which keeps the input expanded. */
  hasSession: boolean
  submitType: 'primary' | 'secondary'
}>()

const emit = defineEmits<{
  'update:instruction': [string]
  'update:comments': [ImageEditComment[]]
  'update:commenting': [boolean]
  'update:expanded': [boolean]
  selectComment: [ImageEditComment]
  submit: []
}>()

const panelId = useId()
const shellRef = ref<HTMLElement | null>(null)
const panelRef = ref<HTMLElement | null>(null)
const submitRef = ref<HTMLElement | null>(null)
const submitSize = useContentSize(submitRef)
const commentButtonRef = ref<InstanceType<typeof UIButton> | null>(null)
const commentsVisible = ref(false)

const placeholder = computed(() =>
  props.resourceType === 'backdrop'
    ? { en: 'Describe changes to this backdrop', zh: '描述对当前背景的修改' }
    : { en: 'Describe changes to this costume', zh: '描述对当前造型的修改' }
)

const instructionLength = computed(() => getStringLengthInCodePoints(props.instruction.trim()))
const canSubmit = computed(
  () =>
    !props.busy &&
    props.expanded &&
    instructionLength.value <= maxImageEditInstructionLength &&
    (instructionLength.value > 0 || props.comments.length > 0)
)

const canCollapse = computed(
  () => props.expanded && !props.busy && !props.commenting && props.comments.length === 0 && !props.hasSession
)

watch([shellRef, canCollapse], ([element, collapsible], _, onCleanup) => {
  if (element == null || !collapsible) return
  const handleOutside = (event: Event) => {
    if (event.target instanceof Node && !element.contains(event.target)) {
      emit('update:expanded', false)
    }
  }
  const signal = getCleanupSignal(onCleanup)
  document.addEventListener('pointerdown', handleOutside, { capture: true, signal })
  document.addEventListener('focusin', handleOutside, { capture: true, signal })
})

watch(
  () => props.busy,
  (busy) => {
    if (busy) commentsVisible.value = false
  }
)

watch(
  () => props.comments.length,
  async (count, previousCount) => {
    if (count !== 0 || previousCount === 0) return
    commentsVisible.value = false
    // The parent leaves commenting mode itself when it clears comments; only a user removal may move focus.
    if (!props.commenting) return
    emit('update:commenting', false)
    // Wait for dropdown teardown before returning focus to the local edit trigger button.
    await nextTick()
    commentButtonRef.value?.focus()
  }
)

async function handleOpen() {
  if (props.busy) return
  emit('update:expanded', true)
  // Wait for the expanded panel to lose `inert` before focusing its textarea.
  await nextTick()
  panelRef.value?.querySelector<HTMLElement>('textarea, input')?.focus({ preventScroll: true })
}

function toggleCommenting() {
  if (props.comments.length > 0) {
    emit('update:commenting', true)
    commentsVisible.value = !commentsVisible.value
  } else {
    emit('update:commenting', !props.commenting)
    commentsVisible.value = false
  }
}

function handleSelectComment(comment: ImageEditComment) {
  commentsVisible.value = false
  emit('selectComment', comment)
}

async function handleRemoveComment(id: string) {
  const next = props.comments.filter((comment) => comment.id !== id)
  emit('update:comments', next)
  if (next.length > 0) {
    // Wait for the removed list row to unmount before restoring focus to the dropdown trigger.
    await nextTick()
    commentButtonRef.value?.focus()
  }
}

function handleFocusIn(event: FocusEvent) {
  if (event.target instanceof HTMLTextAreaElement && props.comments.length === 0) {
    emit('update:commenting', false)
  }
}
</script>

<template>
  <div
    ref="shellRef"
    class="image-edit-shell t-resize mx-auto w-full"
    :style="{ '--edit-submit-width': `${submitSize?.width ?? 96}px` }"
    :class="[expanded ? 'is-expanded max-w-[640px]' : 'max-w-[480px]']"
  >
    <div
      class="image-edit-entry absolute inset-x-0 top-0 flex h-[54px] w-full items-center pl-4"
      :style="{ visibility: expanded ? 'hidden' : 'visible' }"
      :inert="expanded"
      :aria-hidden="expanded"
      @click.self="handleOpen"
    >
      <UIButton
        v-radar="{
          name: 'ai-edit-entry',
          desc: 'Expand the AI editor for this image'
        }"
        type="white"
        class="h-full min-w-0 flex-1 cursor-text justify-start rounded-none border-none p-0 enabled:hover:bg-transparent enabled:active:bg-transparent"
        :class="instruction.trim() !== '' ? 'text-text' : 'text-hint-2'"
        :aria-expanded="expanded"
        :aria-controls="panelId"
        :disabled="busy"
        @click="handleOpen"
      >
        <span class="truncate">{{ instruction.trim() !== '' ? instruction : $t(placeholder) }}</span>
      </UIButton>
    </div>
    <div
      :id="panelId"
      ref="panelRef"
      class="image-edit-panel w-full"
      :style="{ visibility: expanded ? 'visible' : 'hidden' }"
      :inert="!expanded"
      :aria-hidden="!expanded ? true : undefined"
    >
      <SettingsInput
        v-radar="{
          name: resourceType === 'backdrop' ? 'backdrop-edit-instructions' : 'costume-edit-instructions',
          desc: 'Describe changes to the selected image'
        }"
        :value="instruction"
        :placeholder="$t(placeholder)"
        :disabled="busy"
        @update:value="emit('update:instruction', $event)"
        @focusin="handleFocusIn"
      >
        <template #extra>
          <UIDropdown v-model:visible="commentsVisible" trigger="manual" placement="top-start" :disabled="busy">
            <template #trigger>
              <UIButton
                ref="commentButtonRef"
                v-radar="{ name: 'local-edit-tool', desc: 'Select locations and describe changes to them' }"
                type="white"
                icon="position"
                class="gap-1.5 px-2 text-sm"
                :class="{ 'text-primary-main': commenting && !busy }"
                :aria-pressed="commenting"
                :aria-expanded="comments.length > 0 ? commentsVisible : undefined"
                :disabled="busy"
                @click="toggleCommenting"
              >
                {{
                  $t(
                    comments.length === 0
                      ? { en: 'Local edit', zh: '局部修改' }
                      : {
                          en: `${comments.length} ${comments.length === 1 ? 'local edit' : 'local edits'}`,
                          zh: `${comments.length} 处局部修改`
                        }
                  )
                }}
                <UIIcon v-if="comments.length > 0" type="arrowDown" class="h-3 w-3" />
              </UIButton>
            </template>
            <ul class="max-h-64 w-72 overflow-y-auto p-2">
              <li
                v-for="(comment, index) in comments"
                :key="comment.id"
                class="flex items-center gap-2 rounded-sm px-2 py-1 text-sm text-grey-900 hover:bg-grey-300 focus-within:bg-grey-300"
              >
                <button
                  v-radar="{
                    name: 'edit-local-instruction',
                    desc: 'Edit this instruction at its point in the image',
                    attrs: { index: String(index + 1) }
                  }"
                  type="button"
                  class="min-w-0 flex-1 cursor-pointer break-words border-none bg-transparent p-0 text-start text-sm text-text focus-visible:outline-2 focus-visible:outline-primary-main"
                  @click="handleSelectComment(comment)"
                >
                  {{ comment.content }}
                </button>
                <button
                  v-radar="{
                    name: 'remove-local-instruction',
                    desc: 'Remove the edit instruction at this point',
                    attrs: { index: String(index + 1) }
                  }"
                  type="button"
                  class="flex h-7 w-7 flex-none cursor-pointer items-center justify-center rounded-sm border-none bg-transparent text-grey-900 hover:text-primary-main focus-visible:outline-2 focus-visible:outline-primary-main"
                  :title="$t({ en: 'Remove instruction', zh: '移除这条指令' })"
                  @click="handleRemoveComment(comment.id)"
                >
                  <UIIcon type="trash" class="h-4 w-4" />
                </button>
              </li>
            </ul>
          </UIDropdown>
        </template>
        <template #submit>
          <span
            v-if="instructionLength > maxImageEditInstructionLength"
            role="alert"
            class="text-sm text-danger-main tabular-nums"
          >
            {{ instructionLength }}/{{ maxImageEditInstructionLength }}
          </span>
        </template>
      </SettingsInput>
    </div>
    <div ref="submitRef" class="absolute right-4 bottom-3 z-10">
      <UIButton
        v-radar="{
          name: resourceType === 'backdrop' ? 'edit-backdrop-submit' : 'edit-costume-submit',
          desc: 'Apply the instructions to the selected image with AI'
        }"
        :type="submitType"
        :title="$t({ en: 'Generate changes', zh: '生成修改' })"
        :disabled="!canSubmit"
        :loading="generating"
        @click="emit('submit')"
      >
        {{ $t({ en: 'Generate changes', zh: '生成修改' }) }}
      </UIButton>
    </div>
  </div>
</template>

<style scoped>
.image-edit-shell {
  --resize-dur: 300ms;
  --resize-ease: cubic-bezier(0.22, 1, 0.36, 1);
  position: relative;
  height: 56px;
  overflow: hidden;
  border: 1px solid var(--ui-color-grey-400);
  border-radius: var(--ui-border-radius-lg);
  background: var(--ui-color-grey-100);
}

.image-edit-shell.is-expanded {
  height: 140px;
  border-radius: var(--ui-border-radius-md);
}

.image-edit-shell:focus-within {
  border-color: var(--ui-color-primary-500);
}

.t-resize {
  transition:
    max-width var(--resize-dur) var(--resize-ease),
    height var(--resize-dur) var(--resize-ease),
    border-radius 150ms var(--resize-ease);
  will-change: max-width, height;
}

.image-edit-entry,
.image-edit-panel {
  transition:
    opacity 150ms ease-out,
    visibility 150ms;
}

.image-edit-panel,
.is-expanded > .image-edit-entry {
  opacity: 0;
}

.is-expanded > .image-edit-panel {
  opacity: 1;
}

.image-edit-shell:not(.is-expanded) > .image-edit-entry,
.is-expanded > .image-edit-panel {
  transition-duration: 150ms, 0s;
}

.image-edit-panel :deep(.settings-input) {
  height: 138px;
  min-height: 138px;
  border: none;
  border-radius: 0;
  padding: 16px 16px 12px;
}

.image-edit-panel :deep(.settings-input .footer) {
  padding-right: calc(var(--edit-submit-width) + 12px);
}

.image-edit-entry {
  padding-right: calc(var(--edit-submit-width) + 28px);
}

@media (prefers-reduced-motion: reduce) {
  .t-resize {
    transition: none !important;
  }

  .image-edit-entry,
  .image-edit-panel {
    transition: none;
  }
}
</style>
