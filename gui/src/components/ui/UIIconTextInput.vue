<script setup lang="ts">
// This icon text input currently preserves the Account sign-in input style.
// Long term, we should decide whether it should become a UITextInput/UIInputFrame variant or stay as a separate UI primitive.
import { useFieldControlBindings } from './form/field-control-bindings'

withDefaults(
  defineProps<{
    modelValue: string
    type?: string
    placeholder: string
    iconUrl: string
    rightIconLabel?: string
    rightIconUrl?: string | null
  }>(),
  {
    type: 'text',
    rightIconLabel: undefined,
    rightIconUrl: null
  }
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
  'right-icon-click': []
}>()

const { controlBindings, onBlur, onCompositionStart, onCompositionEnd, onInput, validationState } =
  useFieldControlBindings()

function handleInput(event: Event) {
  emit('update:modelValue', (event.target as HTMLInputElement).value)
  onInput()
}
</script>

<template>
  <div class="w-full">
    <div class="relative w-full">
      <span
        aria-hidden="true"
        class="absolute left-3 top-1/2 size-5 -translate-y-1/2 text-text bg-current mask-contain mask-center mask-no-repeat"
        :style="{ maskImage: `url(&quot;${iconUrl}&quot;)` }"
      />
      <input
        :type="type"
        :aria-label="placeholder"
        :placeholder="placeholder"
        :value="modelValue"
        v-bind="controlBindings"
        class="box-border h-account-control w-full rounded-lg border px-3 pl-11 text-base outline-none"
        :class="[
          rightIconUrl != null ? 'pr-11' : '',
          validationState === 'error'
            ? 'border-danger-main focus:ring-1 focus:ring-danger-main'
            : 'border-grey-500 focus:border-primary-main focus:ring-1 focus:ring-primary-main'
        ]"
        @input="handleInput"
        @blur="onBlur"
        @compositionstart="onCompositionStart"
        @compositionend="onCompositionEnd"
      />
      <button
        v-if="rightIconUrl != null"
        type="button"
        class="absolute right-3 top-1/2 h-5 w-5 -translate-y-1/2 cursor-pointer border-none bg-transparent p-0"
        :aria-label="rightIconLabel"
        @mousedown.prevent
        @click="$emit('right-icon-click')"
      >
        <span
          aria-hidden="true"
          class="block size-full text-text bg-current mask-contain mask-center mask-no-repeat"
          :style="{ maskImage: `url(&quot;${rightIconUrl}&quot;)` }"
        />
      </button>
    </div>
  </div>
</template>
