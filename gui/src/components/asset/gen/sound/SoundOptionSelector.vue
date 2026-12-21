<script setup lang="ts" generic="T extends string | number | null">
import { computed, inject } from 'vue'
import type { LocaleMessage } from '@/utils/i18n'
import { UIDropdownWithTooltip, UIIcon, UIMenu, UIMenuGroup, UIMenuItem } from '@/components/ui'
import { settingsInputCtxKey } from '../common/SettingsInput.vue'
import type { SoundSelectOption } from './options'

const props = withDefaults(
  defineProps<{
    value: T
    options: SoundSelectOption<T>[]
    label: LocaleMessage
    menuTitle?: LocaleMessage | null
    radarPrefix: string
    disabled?: boolean
  }>(),
  {
    menuTitle: null,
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
const compact = computed(() => settingsInputCtx?.iconOnly ?? false)

const selectedOption = computed(() => props.options.find((item) => item.value === props.value) ?? props.options[0])

const tooltipText = computed<LocaleMessage>(() => ({
  zh: `${props.label.zh}：${selectedOption.value.label.zh}`,
  en: `${props.label.en}: ${selectedOption.value.label.en}`
}))

function optionKey(value: T): string {
  return value == null ? 'auto' : String(value)
}
</script>

<template>
  <UIDropdownWithTooltip class="rounded-lg" placement="bottom-start" :disabled="effectiveDisabled">
    <template #trigger>
      <button
        v-radar="{
          name: `${radarPrefix}-selector`,
          desc: `Click to select ${label.en.toLowerCase()}`
        }"
        type="button"
        class="group h-8 flex items-center justify-center rounded-md border border-grey-400 bg-grey-100 px-2.5 text-sm text-grey-1000 cursor-pointer hover:bg-grey-300 disabled:cursor-not-allowed disabled:bg-grey-300 disabled:text-grey-600"
        :disabled="effectiveDisabled"
      >
        <span class="inline-flex items-center whitespace-nowrap">
          <span v-if="!compact" class="text-grey-700 group-disabled:text-grey-600">{{
            $t({ zh: `${label.zh}：`, en: `${label.en}:\u00a0` })
          }}</span>
          <span>{{ $t(selectedOption.label) }}</span>
        </span>
      </button>
    </template>

    <template #tooltip-content>
      {{ $t(tooltipText) }}
    </template>

    <template #dropdown-content>
      <UIMenu class="min-w-40 select-none">
        <div class="px-2 pb-1.5 text-xs text-grey-700">
          {{ $t(menuTitle ?? label) }}
        </div>
        <UIMenuGroup>
          <UIMenuItem
            v-for="item in options"
            :key="optionKey(item.value)"
            v-radar="{
              name: `${radarPrefix}-option`,
              desc: `Select ${label.en.toLowerCase()} '${$t(item.label)}'`,
              attrs: { value: optionKey(item.value) }
            }"
            :class="
              value === item.value
                ? 'justify-between gap-3 pr-2 bg-primary-100 font-medium text-grey-1000 hover:bg-primary-100'
                : 'justify-between gap-3 pr-2 text-grey-900'
            "
            @click="emit('update:value', item.value)"
          >
            <span class="whitespace-nowrap">{{ $t(item.label) }}</span>
            <UIIcon v-if="value === item.value" type="check" class="h-4 w-4 flex-none text-primary-main" />
          </UIMenuItem>
        </UIMenuGroup>
      </UIMenu>
    </template>
  </UIDropdownWithTooltip>
</template>
