<script lang="ts">
import type { LocaleMessage } from '@/utils/i18n'

export type SpeechSpeedOption = {
  value: number
  label: LocaleMessage
}

export const DEFAULT_SPEECH_SPEED = 1

export const SPEECH_SPEED_OPTIONS: SpeechSpeedOption[] = [
  { value: 0.8, label: { zh: '0.8x 慢速', en: '0.8x Slow' } },
  { value: 1, label: { zh: '1.0x 正常', en: '1.0x Normal' } },
  { value: 1.25, label: { zh: '1.25x 较快', en: '1.25x Fast' } }
]
</script>

<script setup lang="ts">
import { computed, inject, ref } from 'vue'
import { UIDropdown, UITooltip } from '@/components/ui'
import { settingsInputCtxKey } from '../common/SettingsInput.vue'

const props = withDefaults(
  defineProps<{
    value: number
    disabled?: boolean
  }>(),
  {
    disabled: false
  }
)

const emit = defineEmits<{
  'update:value': [number]
}>()

const settingsInputCtx = inject(settingsInputCtxKey, null)
const effectiveDisabled = computed(
  () => props.disabled || (settingsInputCtx != null && (settingsInputCtx.disabled || settingsInputCtx.readonly))
)

const dropdownVisible = ref(false)
const tooltipVisible = ref(false)

const selectedOption = computed(
  () => SPEECH_SPEED_OPTIONS.find((item) => item.value === props.value) ?? SPEECH_SPEED_OPTIONS[1]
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

function handleSelectSpeed(nextValue: number) {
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
              name: 'speed-selector',
              desc: 'Click to select speech synthesis speed'
            }"
            type="button"
            class="group h-8 flex items-center justify-center rounded-md border border-grey-400 bg-grey-100 px-2.5 text-sm text-grey-1000 cursor-pointer hover:bg-grey-300 disabled:cursor-not-allowed disabled:bg-grey-300 disabled:text-grey-600"
            :disabled="effectiveDisabled"
          >
            <span class="inline-flex items-center whitespace-nowrap">
              <span class="text-grey-700 group-disabled:text-grey-600">{{
                $t({ zh: '语速：', en: 'Speed:\u00a0' })
              }}</span>
              <span>{{ $t(selectedOption.label) }}</span>
            </span>
          </button>
        </template>
        {{
          $t({
            zh: `语速：${selectedOption.label.zh}`,
            en: `Speed: ${selectedOption.label.en}`
          })
        }}
      </UITooltip>
    </template>

    <div class="flex flex-col p-3 select-none">
      <div class="px-3 pb-1.5 text-xs text-grey-700">
        {{ $t({ zh: '语速', en: 'Speed' }) }}
      </div>
      <ul class="m-0 flex min-w-36 list-none flex-col gap-1 p-0">
        <li v-for="item in SPEECH_SPEED_OPTIONS" :key="item.value">
          <button
            v-radar="{
              name: 'speed-option',
              desc: `Select speech speed '${$t(item.label)}'`,
              attrs: { value: String(item.value) }
            }"
            type="button"
            class="h-9 w-full flex items-center justify-between gap-3 rounded-lg border-none px-3 text-sm cursor-pointer transition-colors"
            :class="
              value === item.value
                ? 'bg-primary-100 font-medium text-grey-1000'
                : 'bg-transparent text-grey-900 hover:bg-grey-200'
            "
            @click.stop="handleSelectSpeed(item.value)"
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
