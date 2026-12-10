<script lang="ts">
import type { LocaleMessage } from '@/utils/i18n'
import type { SoundTypeValue } from './SoundTypeSelector.vue'

export type SoundDurationValue = number | null

export type SoundDurationOption = {
  value: SoundDurationValue
  label: LocaleMessage
}

function makeDurationOption(seconds: number): SoundDurationOption {
  return {
    value: seconds,
    label: { zh: `${seconds}s`, en: `${seconds}s` }
  }
}

const AUTO_DURATION_OPTION: SoundDurationOption = {
  value: null,
  label: { zh: '自动', en: 'Auto' }
}

const DURATION_PRESETS_BY_TYPE: Record<SoundTypeValue, number[]> = {
  auto: [2, 5, 15, 30],
  effect: [2, 5, 10],
  ambience: [5, 10, 15],
  music: [10, 20, 30]
}

export function getSoundDurationOptions(soundType: SoundTypeValue): SoundDurationOption[] {
  return [AUTO_DURATION_OPTION, ...DURATION_PRESETS_BY_TYPE[soundType].map(makeDurationOption)]
}
</script>

<script setup lang="ts">
import { computed, inject, ref } from 'vue'
import { UIDropdown, UITooltip } from '@/components/ui'
import { settingsInputCtxKey } from '../common/SettingsInput.vue'

const props = withDefaults(
  defineProps<{
    value: SoundDurationValue
    soundType: SoundTypeValue
    disabled?: boolean
  }>(),
  {
    disabled: false
  }
)

const emit = defineEmits<{
  'update:value': [SoundDurationValue]
}>()

const settingsInputCtx = inject(settingsInputCtxKey, null)
const effectiveDisabled = computed(
  () => props.disabled || (settingsInputCtx != null && (settingsInputCtx.disabled || settingsInputCtx.readonly))
)

const dropdownVisible = ref(false)
const tooltipVisible = ref(false)

const options = computed(() => getSoundDurationOptions(props.soundType))

const selectedOption = computed(() => options.value.find((item) => item.value === props.value) ?? options.value[0])

function handleDropdownVisibleChange(visible: boolean) {
  dropdownVisible.value = visible
  if (visible) {
    tooltipVisible.value = false
  }
}

function handleTooltipVisibleChange(visible: boolean) {
  tooltipVisible.value = visible && !dropdownVisible.value
}

function handleSelectDuration(nextValue: SoundDurationValue) {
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
              name: 'sound-duration-selector',
              desc: 'Click to select target sound duration'
            }"
            type="button"
            class="group h-8 flex items-center justify-center rounded-md border border-grey-400 bg-grey-100 px-2.5 text-sm text-grey-1000 cursor-pointer hover:bg-grey-300 disabled:cursor-not-allowed disabled:bg-grey-300 disabled:text-grey-600"
            :disabled="effectiveDisabled"
          >
            <span class="inline-flex items-center whitespace-nowrap">
              <span class="text-grey-700 group-disabled:text-grey-600">{{
                $t({ zh: '时长：', en: 'Duration:\u00a0' })
              }}</span>
              <span>{{ $t(selectedOption.label) }}</span>
            </span>
          </button>
        </template>
        {{
          $t({
            zh: `时长：${selectedOption.label.zh}`,
            en: `Duration: ${selectedOption.label.en}`
          })
        }}
      </UITooltip>
    </template>

    <div class="flex flex-col p-3 select-none">
      <div class="px-3 pb-1.5 text-xs text-grey-700">
        {{ $t({ zh: '时长', en: 'Duration' }) }}
      </div>
      <ul class="m-0 flex min-w-36 list-none flex-col gap-1 p-0">
        <li v-for="item in options" :key="item.value == null ? 'auto' : String(item.value)">
          <button
            v-radar="{
              name: 'sound-duration-option',
              desc: `Select duration '${$t(item.label)}'`,
              attrs: { value: item.value == null ? 'auto' : String(item.value) }
            }"
            type="button"
            class="h-9 w-full flex items-center justify-between gap-3 rounded-lg border-none px-3 text-sm cursor-pointer transition-colors"
            :class="
              value === item.value
                ? 'bg-primary-100 font-medium text-grey-1000'
                : 'bg-transparent text-grey-900 hover:bg-grey-200'
            "
            @click.stop="handleSelectDuration(item.value)"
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
