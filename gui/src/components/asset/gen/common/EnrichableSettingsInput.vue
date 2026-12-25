<script lang="ts" setup>
import { computed, ref } from 'vue'
import { DotLottieVue } from '@lottiefiles/dotlottie-vue'
import { useI18n } from '@/utils/i18n'
import enrichIcon from './enrich.svg?raw'
import SettingsInput from './SettingsInput.vue'

const enrichingFileUrl = new URL('./enriching.lottie', import.meta.url).href

const props = withDefaults(
  defineProps<{
    description: string
    /**
     * If `descriptionPlaceholder` is provided and `description` is empty,
     * `description` will be synchronized with the placeholder value on the first focus.
     */
    descriptionPlaceholder?: string | null
    /** Plain textarea placeholder, used when there is no `descriptionPlaceholder` or after it has been adopted. */
    placeholder?: string | null
    maxlength?: number | null
    enriching?: boolean
    disabled?: boolean
    readonly?: boolean
  }>(),
  {
    descriptionPlaceholder: null,
    placeholder: null,
    maxlength: null,
    enriching: false,
    disabled: false,
    readonly: false
  }
)

const emit = defineEmits<{
  'update:description': [string]
  enrich: []
}>()

const { t } = useI18n()

const focus = ref(false)
const adopted = ref(false)

const enrichShow = computed(() => !props.readonly && focus.value && props.description.length > 0)

const resolvedPlaceholder = computed(() =>
  !adopted.value && props.descriptionPlaceholder != null && props.descriptionPlaceholder !== ''
    ? props.descriptionPlaceholder
    : props.placeholder ?? t({ zh: '请输入描述', en: 'Please enter description' })
)

function onFocus() {
  focus.value = true
  if (!adopted.value && props.description === '') {
    emit('update:description', props.descriptionPlaceholder ?? '')
    adopted.value = true
  }
}

const inputRef = ref<InstanceType<typeof SettingsInput> | null>(null)
defineExpose({
  focus() {
    inputRef.value?.focus()
  }
})
</script>

<template>
  <SettingsInput
    ref="inputRef"
    :value="description"
    :placeholder="resolvedPlaceholder"
    :maxlength="maxlength"
    :disabled="disabled || enriching"
    :readonly="readonly"
    :active="enriching"
    :textarea-radar="{ name: 'description', desc: 'Description input field for generation' }"
    @update:value="emit('update:description', $event)"
    @focus="onFocus"
    @blur="focus = false"
  >
    <template #inline-actions>
      <span v-if="enriching" class="enriching">
        <DotLottieVue class="animation" autoplay loop :src="enrichingFileUrl" />
        {{ $t({ zh: '正在丰富细节', en: 'Enriching details' }) }}
      </span>
      <!-- TODO: Standardize this button variant once the design system specification is finalized. -->
      <button
        v-else-if="enrichShow"
        v-radar="{ name: 'enrich-details', desc: 'Click to enrich the description' }"
        class="enrich-btn"
        @mousedown.prevent
        @click="emit('enrich')"
      >
        <!-- eslint-disable-next-line vue/no-v-html -->
        <div class="icon" v-html="enrichIcon"></div>
        {{ $t({ zh: '丰富细节', en: 'Enrich details' }) }}
      </button>
    </template>
    <template #extra>
      <slot name="extra"></slot>
    </template>
    <template #submit>
      <slot name="submit"></slot>
    </template>
  </SettingsInput>
</template>

<style scoped>
.enriching {
  display: flex;
  align-items: center;
  gap: 2px;
  height: fit-content;
  font-size: 12px;
  color: var(--ui-color-turquoise-500);
}

.enriching .animation {
  width: 16px;
  height: 16px;
}

.enrich-btn {
  border: 1px solid var(--ui-color-turquoise-300);
  border-radius: 4px;
  background-color: var(--ui-color-turquoise-200);
  color: var(--ui-color-turquoise-500);
  padding: 0 8px;
  font-size: 12px;
  display: flex;
  align-items: center;
  vertical-align: middle;
  height: 22px;
  cursor: pointer;
  position: relative;
}

.enrich-btn .icon {
  width: 14px;
  height: 14px;
}

.enrich-btn:hover {
  background-color: var(--ui-color-turquoise-100);
}
</style>
