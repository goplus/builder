<script lang="ts">
import type { LocaleMessage } from '@/utils/i18n'

export type SoundTypeValue = 'auto' | 'effect' | 'ambience' | 'music'

export type SoundTypeOption = {
  value: SoundTypeValue
  label: LocaleMessage
}

export const DEFAULT_SOUND_TYPE: SoundTypeValue = 'auto'

export const SOUND_TYPE_OPTIONS: SoundTypeOption[] = [
  { value: 'auto', label: { zh: '自动', en: 'Auto' } },
  { value: 'effect', label: { zh: '音效', en: 'Sound Effect' } },
  { value: 'ambience', label: { zh: '环境音', en: 'Ambience' } },
  { value: 'music', label: { zh: '背景音乐', en: 'Music' } }
]
</script>

<script setup lang="ts">
import { computed, inject, ref } from 'vue'
import { UIDropdown, UITooltip } from '@/components/ui'
import { settingsInputCtxKey } from '../common/SettingsInput.vue'

const props = withDefaults(
  defineProps<{
    value: SoundTypeValue
    disabled?: boolean
  }>(),
  {
    disabled: false
  }
)

const emit = defineEmits<{
  'update:value': [SoundTypeValue]
}>()

const settingsInputCtx = inject(settingsInputCtxKey, null)
const effectiveDisabled = computed(
  () => props.disabled || (settingsInputCtx != null && (settingsInputCtx.disabled || settingsInputCtx.readonly))
)

const dropdownVisible = ref(false)
const tooltipVisible = ref(false)

const selectedOption = computed(
  () => SOUND_TYPE_OPTIONS.find((item) => item.value === props.value) ?? SOUND_TYPE_OPTIONS[0]
)

function handleDropdownVisibleChange(visible: boolean) {
  dropdownVisible.value = visible
  if (visible) {
    tooltipVisible.value = false
  }
}

function handleTooltipVisibleChange(visible: boolean) {
  tooltipVisible.value = visible && !dropdownVisible.value
}

function handleSelectType(nextValue: SoundTypeValue) {
  emit('update:value', nextValue)
  dropdownVisible.value = false
}
</script>

<template>
  <UIDropdown
    class="rounded-lg"
    trigger="click"
    placement="bottom-start"
    :disabled="effectiveDisabled"
    :visible="dropdownVisible"
    @update:visible="handleDropdownVisibleChange"
  >
    <template #trigger>
      <UITooltip :visible="tooltipVisible" @update:visible="handleTooltipVisibleChange">
        <template #trigger>
          <button
            v-radar="{
              name: 'sound-type-selector',
              desc: 'Click to select sound type'
            }"
            type="button"
            class="group h-8 flex items-center justify-center rounded-md border border-grey-400 bg-grey-100 px-2.5 text-sm text-grey-1000 cursor-pointer hover:bg-grey-300 disabled:cursor-not-allowed disabled:bg-grey-300 disabled:text-grey-600"
            :disabled="effectiveDisabled"
          >
            <span class="inline-flex items-center whitespace-nowrap">
              <span class="text-grey-700 group-disabled:text-grey-600">{{
                $t({ zh: '类型：', en: 'Type:\u00a0' })
              }}</span>
              <span>{{ $t(selectedOption.label) }}</span>
            </span>
          </button>
        </template>
        {{
          $t({
            zh: `类型：${selectedOption.label.zh}`,
            en: `Type: ${selectedOption.label.en}`
          })
        }}
      </UITooltip>
    </template>

    <div class="flex flex-col p-3 select-none">
      <div class="px-3 pb-1.5 text-xs text-grey-700">
        {{ $t({ zh: '声音类型', en: 'Sound type' }) }}
      </div>
      <ul class="m-0 flex min-w-36 list-none flex-col gap-1 p-0">
        <li v-for="item in SOUND_TYPE_OPTIONS" :key="item.value">
          <button
            v-radar="{
              name: 'sound-type-option',
              desc: `Select sound type '${$t(item.label)}'`,
              attrs: { value: item.value }
            }"
            type="button"
            class="h-9 w-full flex items-center justify-between gap-3 rounded-lg border-none px-3 text-sm cursor-pointer transition-colors"
            :class="
              value === item.value
                ? 'bg-primary-100 font-medium text-grey-1000'
                : 'bg-transparent text-grey-900 hover:bg-grey-200'
            "
            @click.stop="handleSelectType(item.value)"
          >
            <span class="whitespace-nowrap">{{ $t(item.label) }}</span>
            <svg
              v-if="value === item.value"
              class="h-4 w-4 flex-none text-primary-main"
              viewBox="0 0 16 16"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
            >
              <path
                d="M3.5 8.2L6.6 11.3L12.5 5.2"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </button>
        </li>
      </ul>
    </div>
  </UIDropdown>
</template>
