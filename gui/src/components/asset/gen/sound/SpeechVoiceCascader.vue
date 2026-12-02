<script lang="ts">
import type { LocaleMessage } from '@/utils/i18n'

export type SpeechVoiceCategory = 'male' | 'female' | 'child'

export type SpeechVoiceOption = {
  value: string
  label: LocaleMessage
}

export const DEFAULT_SPEECH_VOICE_CATEGORY: SpeechVoiceCategory = 'female'

export const SPEECH_VOICE_CATEGORIES: Array<{ value: SpeechVoiceCategory; label: LocaleMessage }> = [
  { value: 'male', label: { zh: '男声', en: 'Male' } },
  { value: 'female', label: { zh: '女声', en: 'Female' } },
  { value: 'child', label: { zh: '童声', en: 'Child' } }
]

export const SPEECH_VOICES_BY_CATEGORY: Record<SpeechVoiceCategory, SpeechVoiceOption[]> = {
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

const PROGRESS_RADIUS = 10.5
const PROGRESS_CIRCUMFERENCE = 2 * Math.PI * PROGRESS_RADIUS
</script>

<script setup lang="ts">
import { computed, inject, ref, watch } from 'vue'
import { useMessageHandle } from '@/utils/exception'
import { UIDropdown, UITooltip } from '@/components/ui'
import { settingsInputCtxKey } from '../common/SettingsInput.vue'

const props = withDefaults(
  defineProps<{
    category: SpeechVoiceCategory
    voice: string
    disabled?: boolean
    playingVoice?: string | null
    playingProgress?: number
    playVoice: (voiceId: string) => Promise<void>
  }>(),
  {
    disabled: false,
    playingVoice: null,
    playingProgress: 0
  }
)

const emit = defineEmits<{
  'update:category': [SpeechVoiceCategory]
  'update:voice': [string]
  stopPreview: []
}>()

const settingsInputCtx = inject(settingsInputCtxKey, null)
const effectiveDisabled = computed(
  () => props.disabled || (settingsInputCtx != null && (settingsInputCtx.disabled || settingsInputCtx.readonly))
)

const dropdownVisible = ref(false)
const tooltipVisible = ref(false)
const previewLoadingVoice = ref<string | null>(null)

const lastVoiceByCategory: Record<SpeechVoiceCategory, string> = {
  male: SPEECH_VOICES_BY_CATEGORY.male[0].value,
  female: SPEECH_VOICES_BY_CATEGORY.female[0].value,
  child: SPEECH_VOICES_BY_CATEGORY.child[0].value
}

watch(
  [() => props.category, () => props.voice],
  ([cat, v]) => {
    if (SPEECH_VOICES_BY_CATEGORY[cat].some((item) => item.value === v)) {
      lastVoiceByCategory[cat] = v
    }
  },
  { immediate: true }
)

const activeVoices = computed(() => SPEECH_VOICES_BY_CATEGORY[props.category])

const selectedCategoryLabel = computed(
  () => SPEECH_VOICE_CATEGORIES.find((c) => c.value === props.category)?.label ?? SPEECH_VOICE_CATEGORIES[1].label
)

const selectedVoiceLabel = computed(() => {
  for (const cat of SPEECH_VOICE_CATEGORIES) {
    const found = SPEECH_VOICES_BY_CATEGORY[cat.value].find((v) => v.value === props.voice)
    if (found != null) return found.label
  }
  return SPEECH_VOICES_BY_CATEGORY[DEFAULT_SPEECH_VOICE_CATEGORY][0].label
})

const progressDashOffset = computed(() => {
  const clamped = Math.max(0, Math.min(1, props.playingProgress))
  return PROGRESS_CIRCUMFERENCE * (1 - clamped)
})

function handleDropdownVisibleChange(visible: boolean) {
  dropdownVisible.value = visible
  if (visible) {
    tooltipVisible.value = false
  } else {
    emit('stopPreview')
  }
}

function handleTooltipVisibleChange(visible: boolean) {
  tooltipVisible.value = visible && !dropdownVisible.value
}

function handleSelectCategory(nextCategory: SpeechVoiceCategory) {
  if (props.category === nextCategory) return
  emit('stopPreview')
  emit('update:category', nextCategory)
  emit('update:voice', lastVoiceByCategory[nextCategory])
}

function handleSelectVoice(voiceId: string) {
  emit('stopPreview')
  lastVoiceByCategory[props.category] = voiceId
  emit('update:voice', voiceId)
  dropdownVisible.value = false
}

const runPlayVoice = useMessageHandle(
  async (voiceId: string) => {
    previewLoadingVoice.value = voiceId
    try {
      await props.playVoice(voiceId)
    } finally {
      if (previewLoadingVoice.value === voiceId) {
        previewLoadingVoice.value = null
      }
    }
  },
  { zh: '试听音色失败', en: 'Failed to preview voice' }
).fn

function handleTogglePreview(voiceId: string) {
  if (props.playingVoice === voiceId) {
    emit('stopPreview')
    return
  }
  if (previewLoadingVoice.value === voiceId) return
  runPlayVoice(voiceId)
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
              desc: 'Click to select voice category and timbre for speech synthesis'
            }"
            type="button"
            class="h-8 flex items-center justify-center rounded-md border border-grey-400 bg-grey-100 px-2.5 text-sm text-grey-900 cursor-pointer hover:bg-grey-300 disabled:cursor-not-allowed disabled:bg-grey-300 disabled:text-grey-600"
            :disabled="effectiveDisabled"
          >
            <span class="whitespace-nowrap">
              {{ `${$t(selectedCategoryLabel)} · ${$t(selectedVoiceLabel)}` }}
            </span>
          </button>
        </template>
        {{
          $t({
            zh: `音色：${selectedCategoryLabel.zh} / ${selectedVoiceLabel.zh}`,
            en: `Voice: ${selectedCategoryLabel.en} / ${selectedVoiceLabel.en}`
          })
        }}
      </UITooltip>
    </template>

    <div class="flex flex-row gap-2 p-3 select-none">
      <div class="flex flex-col">
        <div class="px-3 pb-1.5 text-xs text-grey-700">
          {{ $t({ zh: '人声类型', en: 'Voice type' }) }}
        </div>
        <ul class="m-0 flex min-w-32 list-none flex-col gap-1 p-0">
          <li v-for="item in SPEECH_VOICE_CATEGORIES" :key="item.value">
            <button
              v-radar="{
                name: 'voice-category-option',
                desc: `Show voices under '${$t(item.label)}'`,
                attrs: { value: item.value }
              }"
              type="button"
              class="h-9 w-full flex items-center justify-between gap-3 rounded-lg border-none px-3 text-sm cursor-pointer transition-colors"
              :class="
                category === item.value
                  ? 'bg-primary-100 font-medium text-grey-1000'
                  : 'bg-transparent text-grey-900 hover:bg-grey-200'
              "
              @click.stop="handleSelectCategory(item.value)"
            >
              <span class="whitespace-nowrap">{{ $t(item.label) }}</span>
              <svg
                v-if="category === item.value"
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

      <div class="flex flex-col">
        <div class="px-2 pb-1.5 text-xs text-grey-700">
          {{ $t({ zh: '音色', en: 'Voice' }) }}
        </div>
        <ul class="m-0 flex min-w-44 list-none flex-col gap-1 p-0">
          <li v-for="item in activeVoices" :key="item.value">
            <div
              class="h-9 w-full flex items-center gap-2 rounded-lg pl-2 pr-3 text-sm transition-colors"
              :class="
                voice === item.value
                  ? 'bg-primary-100 font-medium text-grey-1000'
                  : 'bg-transparent text-grey-900 hover:bg-grey-200'
              "
            >
              <button
                v-radar="{
                  name: 'voice-preview-button',
                  desc: `Preview voice '${$t(item.label)}'`,
                  attrs: { value: item.value }
                }"
                type="button"
                data-test="play-control"
                class="relative flex h-6 w-6 flex-none items-center justify-center rounded-full border-none p-0 cursor-pointer transition-transform hover:scale-110"
                :class="
                  playingVoice === item.value || previewLoadingVoice === item.value
                    ? 'bg-transparent text-primary-main'
                    : 'bg-primary-main text-grey-100 hover:bg-primary-400 active:bg-primary-600'
                "
                @click.stop="handleTogglePreview(item.value)"
              >
                <svg
                  v-if="playingVoice === item.value || previewLoadingVoice === item.value"
                  class="h-6 w-6 -rotate-90"
                  viewBox="0 0 24 24"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" :r="PROGRESS_RADIUS" stroke="var(--ui-color-primary-300)" stroke-width="2" />
                  <circle
                    cx="12"
                    cy="12"
                    :r="PROGRESS_RADIUS"
                    stroke="var(--ui-color-primary-main)"
                    stroke-width="2"
                    stroke-linecap="round"
                    :stroke-dasharray="PROGRESS_CIRCUMFERENCE"
                    :stroke-dashoffset="
                      previewLoadingVoice === item.value ? PROGRESS_CIRCUMFERENCE * 0.72 : progressDashOffset
                    "
                  />
                </svg>
                <span
                  v-if="playingVoice === item.value || previewLoadingVoice === item.value"
                  class="absolute h-2 w-2 rounded-[1.5px] bg-primary-main"
                ></span>
                <svg
                  v-else
                  class="h-3 w-3 translate-x-[0.5px]"
                  viewBox="0 0 12 12"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                  aria-hidden="true"
                >
                  <path d="M3.2 2.2L9.6 6L3.2 9.8V2.2Z" fill="currentColor" />
                </svg>
              </button>

              <button
                v-radar="{
                  name: 'voice-option',
                  desc: `Select voice '${$t(item.label)}'`,
                  attrs: { value: item.value }
                }"
                type="button"
                class="h-full flex-1 flex items-center justify-between gap-3 border-none bg-transparent p-0 text-sm font-inherit text-inherit text-left cursor-pointer"
                @click.stop="handleSelectVoice(item.value)"
              >
                <span class="whitespace-nowrap">{{ $t(item.label) }}</span>
                <svg
                  v-if="voice === item.value"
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
            </div>
          </li>
        </ul>
      </div>
    </div>
  </UIDropdown>
</template>
