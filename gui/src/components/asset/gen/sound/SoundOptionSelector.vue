<script setup lang="ts" generic="T extends string | number | null">
import { computed, inject, ref } from 'vue'
import type { LocaleMessage } from '@/utils/i18n'
import { UIDropdown, UITooltip } from '@/components/ui'
import { settingsInputCtxKey } from '../common/SettingsInput.vue'
import type { SoundSelectOption } from './options'

const props = withDefaults(
  defineProps<{
    value: T
    options: SoundSelectOption<T>[]
    label: LocaleMessage
    menuTitle?: LocaleMessage
    radarName: string
    radarDesc: string
    optionRadarName: string
    optionRadarDescPrefix: string
    disabled?: boolean
  }>(),
  {
    menuTitle: undefined,
    disabled: false
  }
)

const emit = defineEmits<{
  'update:value': [T]
}>()

const settingsInputCtx = inject(settingsInputCtxKey, null)
const effectiveDisabled = computed(
  () => props.disabled || (settingsInputCtx != null && (settingsInputCtx.disabled || settingsInputCtx.readonly))
)

const dropdownVisible = ref(false)
const tooltipVisible = ref(false)

const selectedOption = computed(() => props.options.find((item) => item.value === props.value) ?? props.options[0])

const resolvedMenuTitle = computed(() => props.menuTitle ?? props.label)

function handleDropdownVisibleChange(visible: boolean) {
  dropdownVisible.value = visible
  if (visible) {
    tooltipVisible.value = false
  }
}

function handleTooltipVisibleChange(visible: boolean) {
  tooltipVisible.value = visible && !dropdownVisible.value
}

function handleSelect(nextValue: T) {
  emit('update:value', nextValue)
  dropdownVisible.value = false
}

function optionKey(value: T): string {
  return value == null ? 'auto' : String(value)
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
              name: radarName,
              desc: radarDesc
            }"
            type="button"
            class="group h-8 flex items-center justify-center rounded-md border border-grey-400 bg-grey-100 px-2.5 text-sm text-grey-1000 cursor-pointer hover:bg-grey-300 disabled:cursor-not-allowed disabled:bg-grey-300 disabled:text-grey-600"
            :disabled="effectiveDisabled"
          >
            <span class="inline-flex items-center whitespace-nowrap">
              <span class="text-grey-700 group-disabled:text-grey-600">{{
                $t({ zh: `${label.zh}：`, en: `${label.en}:\u00a0` })
              }}</span>
              <span>{{ $t(selectedOption.label) }}</span>
            </span>
          </button>
        </template>
        {{
          $t({
            zh: `${label.zh}：${selectedOption.label.zh}`,
            en: `${label.en}: ${selectedOption.label.en}`
          })
        }}
      </UITooltip>
    </template>

    <div class="flex flex-col p-3 select-none">
      <div class="px-3 pb-1.5 text-xs text-grey-700">
        {{ $t(resolvedMenuTitle) }}
      </div>
      <ul class="m-0 flex min-w-36 list-none flex-col gap-1 p-0">
        <li v-for="item in options" :key="optionKey(item.value)">
          <button
            v-radar="{
              name: optionRadarName,
              desc: `${optionRadarDescPrefix} '${$t(item.label)}'`,
              attrs: { value: optionKey(item.value) }
            }"
            type="button"
            class="h-9 w-full flex items-center justify-between gap-3 rounded-lg border-none px-3 text-sm cursor-pointer transition-colors"
            :class="
              value === item.value
                ? 'bg-primary-100 font-medium text-grey-1000'
                : 'bg-transparent text-grey-900 hover:bg-grey-200'
            "
            @click.stop="handleSelect(item.value)"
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
