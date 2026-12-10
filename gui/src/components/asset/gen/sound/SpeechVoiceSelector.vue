<script lang="ts">
import type { LocaleMessage } from '@/utils/i18n'

export type SpeechVoiceCategory = 'male' | 'female' | 'child'

export type SpeechVoiceActor = {
  value: string
  label: LocaleMessage
}

export const DEFAULT_SPEECH_VOICE_CATEGORY: SpeechVoiceCategory = 'female'

export const SPEECH_VOICE_CATEGORIES: Array<{ value: SpeechVoiceCategory; label: LocaleMessage }> = [
  { value: 'female', label: { zh: '女声', en: 'Female' } },
  { value: 'male', label: { zh: '男声', en: 'Male' } },
  { value: 'child', label: { zh: '童声', en: 'Child' } }
]

// Fixed order matches backend speechVoiceCategoryMap for 4 parallel takes.
export const SPEECH_VOICES_BY_CATEGORY: Record<SpeechVoiceCategory, SpeechVoiceActor[]> = {
  male: [
    { value: 'xunanchuan_v3.1', label: { zh: '磁性男声', en: 'Deep Male' } },
    { value: 'longanyang_v3.1', label: { zh: '阳光青年', en: 'Sunny Youth' } },
    { value: 'longanlang_v3.1', label: { zh: '清爽青年', en: 'Crisp Youth' } },
    { value: 'longsanshu_v3.1', label: { zh: '沉稳大叔', en: 'Steady Uncle' } }
  ],
  female: [
    { value: 'longanlingxin_v3.1', label: { zh: '温柔女声', en: 'Gentle Female' } },
    { value: 'longanhuan_v3.1', label: { zh: '活泼女声', en: 'Lively Female' } },
    { value: 'longanfengyue_v3.1', label: { zh: '亲切女声', en: 'Warm Female' } },
    { value: 'longanlingxi_v3.1', label: { zh: '甜美少女', en: 'Sweet Girl' } }
  ],
  child: [
    { value: 'longjielidou_v3.1', label: { zh: '天真男童', en: 'Playful Boy' } },
    { value: 'longpaopao_v3.1', label: { zh: '软糯女童', en: 'Sweet Child' } },
    { value: 'longniuniu_v3.1', label: { zh: '阳光男童', en: 'Sunny Boy' } },
    { value: 'longhuohuo_v3.1', label: { zh: '顽皮少年', en: 'Lively Kid' } }
  ]
}
</script>

<script setup lang="ts">
import { computed, inject, ref } from 'vue'
import { UIDropdown, UITooltip } from '@/components/ui'
import { settingsInputCtxKey } from '../common/SettingsInput.vue'

const props = withDefaults(
  defineProps<{
    value: SpeechVoiceCategory
    disabled?: boolean
  }>(),
  {
    disabled: false
  }
)

const emit = defineEmits<{
  'update:value': [SpeechVoiceCategory]
}>()

const settingsInputCtx = inject(settingsInputCtxKey, null)
const effectiveDisabled = computed(
  () => props.disabled || (settingsInputCtx != null && (settingsInputCtx.disabled || settingsInputCtx.readonly))
)

const dropdownVisible = ref(false)
const tooltipVisible = ref(false)

const selectedCategory = computed(
  () => SPEECH_VOICE_CATEGORIES.find((item) => item.value === props.value) ?? SPEECH_VOICE_CATEGORIES[0]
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

function handleSelectCategory(nextValue: SpeechVoiceCategory) {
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
              name: 'voice-selector',
              desc: 'Click to select voice category'
            }"
            type="button"
            class="group h-8 flex items-center justify-center rounded-md border border-grey-400 bg-grey-100 px-2.5 text-sm text-grey-1000 cursor-pointer hover:bg-grey-300 disabled:cursor-not-allowed disabled:bg-grey-300 disabled:text-grey-600"
            :disabled="effectiveDisabled"
          >
            <span class="inline-flex items-center whitespace-nowrap">
              <span class="text-grey-700 group-disabled:text-grey-600">{{
                $t({ zh: '人声：', en: 'Voice:\u00a0' })
              }}</span>
              <span>{{ $t(selectedCategory.label) }}</span>
            </span>
          </button>
        </template>
        {{
          $t({
            zh: `人声：${selectedCategory.label.zh}`,
            en: `Voice: ${selectedCategory.label.en}`
          })
        }}
      </UITooltip>
    </template>

    <div class="flex flex-col p-3 select-none">
      <div class="px-3 pb-1.5 text-xs text-grey-700">
        {{ $t({ zh: '人声', en: 'Voice' }) }}
      </div>
      <ul class="m-0 flex min-w-36 list-none flex-col gap-1 p-0">
        <li v-for="item in SPEECH_VOICE_CATEGORIES" :key="item.value">
          <button
            v-radar="{
              name: 'voice-category-option',
              desc: `Select voice '${$t(item.label)}'`,
              attrs: { value: item.value }
            }"
            type="button"
            class="h-9 w-full flex items-center justify-between gap-3 rounded-lg border-none px-3 text-sm cursor-pointer transition-colors"
            :class="
              value === item.value
                ? 'bg-primary-100 font-medium text-grey-1000'
                : 'bg-transparent text-grey-900 hover:bg-grey-200'
            "
            @click.stop="handleSelectCategory(item.value)"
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
