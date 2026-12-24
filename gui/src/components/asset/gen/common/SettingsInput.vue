<script lang="ts">
type SettingsInputCtx = {
  iconOnly: boolean
  readonly: boolean
  disabled: boolean
}

export const settingsInputCtxKey: InjectionKey<ShallowReactive<SettingsInputCtx>> = Symbol('settingsInputCtxKey')
</script>

<script lang="ts" setup>
import { watch, ref, provide, type InjectionKey, type ShallowReactive, shallowReactive, watchEffect } from 'vue'
import { useContentSize } from '@/utils/dom'
import type { RadarNodeMeta } from '@/utils/radar'

const props = withDefaults(
  defineProps<{
    value: string
    placeholder?: string
    maxlength?: number | null
    disabled?: boolean
    readonly?: boolean
    /** Keep the focused border highlight active (e.g. while enriching). */
    active?: boolean
    textareaRadar?: RadarNodeMeta
  }>(),
  {
    placeholder: '',
    maxlength: null,
    disabled: false,
    readonly: false,
    active: false,
    textareaRadar: () => ({ name: 'input', desc: 'Text input field for generation' })
  }
)

const emit = defineEmits<{
  'update:value': [string]
  focus: []
  blur: []
}>()

const onInput = (e: Event) => {
  const target = e.target
  if (target instanceof HTMLTextAreaElement) {
    emit('update:value', target.value)
  }
}

const textareaRef = ref<HTMLTextAreaElement | null>(null)
defineExpose({
  focus() {
    textareaRef.value?.focus({ preventScroll: true })
  }
})

const ctx = shallowReactive({
  iconOnly: false,
  readonly: false,
  disabled: false
})

watchEffect(() => {
  ctx.disabled = props.disabled
  ctx.readonly = props.readonly
})

const wrapperRef = ref<HTMLElement | null>(null)
const wrapperSize = useContentSize(wrapperRef)

const iconOnlyThreshold = 550
watch(
  wrapperSize,
  (wrapperSize) => {
    if (wrapperSize == null) return
    ctx.iconOnly = wrapperSize.width < iconOnlyThreshold
  },
  { immediate: true }
)

provide(settingsInputCtxKey, ctx)
</script>

<template>
  <div ref="wrapperRef" class="settings-input" :class="{ disabled: ctx.disabled, readonly: ctx.readonly, active }">
    <div class="main">
      <div class="mirror" aria-hidden="true">
        <span class="mirror-text">{{ value }}</span>
        <div v-if="$slots['inline-actions'] != null" class="mirror-actions">
          <slot name="inline-actions"></slot>
        </div>
      </div>
      <textarea
        ref="textareaRef"
        v-radar="textareaRadar"
        class="textarea"
        :placeholder="placeholder"
        :value="value"
        :maxlength="maxlength ?? undefined"
        :disabled="ctx.disabled"
        :readonly="ctx.readonly"
        @input="onInput"
        @focus="emit('focus')"
        @blur="emit('blur')"
      />
    </div>
    <div class="footer">
      <div class="extra">
        <slot name="extra"></slot>
      </div>
      <slot v-if="!ctx.readonly" name="submit"></slot>
    </div>
  </div>
</template>

<style scoped>
.settings-input {
  width: 100%;
  min-height: 172px;
  max-height: 300px;
  border: 1px solid var(--ui-color-grey-400);
  border-radius: var(--ui-border-radius-md);
  background: var(--ui-color-grey-100);
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 24px;
  transition: border-color 0.2s ease;
}

.settings-input:has(.textarea:focus),
.settings-input.active {
  border-color: var(--ui-color-turquoise-500);
}

.settings-input.disabled:has(.textarea:focus),
.settings-input.readonly:has(.textarea:focus) {
  border-color: var(--ui-color-grey-400);
}

.settings-input.disabled .main {
  overflow: hidden;
}

.settings-input.disabled .main .textarea {
  cursor: not-allowed;
  color: var(--ui-color-grey-600);
}

.settings-input .main {
  position: relative;
  flex: 1;
  padding: 4px 0;
  display: grid;
  overflow-y: auto;
}

.settings-input .main .textarea,
.settings-input .main .mirror {
  grid-area: 1 / 1 / 2 / 2;
  padding: 0;
  margin: 0;
  font: inherit;
  font-size: 14px;
  line-height: 1.6;
  width: 100%;
  box-sizing: border-box;
  white-space: pre-wrap;
  word-break: break-all;
  overflow-wrap: anywhere;
}

.settings-input .main .textarea {
  /* Let .main scroll the textarea and its mirror together. */
  overflow: hidden;
  border: none;
  resize: none;
  background: transparent;
  color: var(--ui-color-grey-900);
  caret-color: var(--ui-color-turquoise-500);
}

.settings-input .main .textarea[readonly]:not(:disabled) {
  color: var(--ui-color-grey-1000);
}

.settings-input .main .textarea::placeholder {
  color: var(--ui-color-grey-700);
}

.settings-input .main .textarea:focus {
  outline: none;
}

.settings-input .main .mirror-text {
  visibility: hidden;
  pointer-events: none;
  display: inline;
}

.settings-input .main .mirror-actions {
  display: inline-flex;
  margin-left: 12px;
  pointer-events: auto;
}

.settings-input .footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.settings-input .footer .extra {
  display: flex;
  padding: 4px;
  gap: 8px;
  flex: 1 1 0;
  width: max-content;
  overflow: hidden;
}

.settings-input .footer .extra > * {
  flex-shrink: 0;
}
</style>
