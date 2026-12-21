<script setup lang="ts">
import { computed, inject, ref, watch } from 'vue'
import { useI18n } from '@/utils/i18n'
import type { SpeechVoice } from '@/apis/aigc'
import { UIDropdown, UIIcon } from '@/components/ui'
import SoundPlayer from '@/components/editor/game/stage/sound/SoundPlayer.vue'
import { settingsInputCtxKey } from '../common/SettingsInput.vue'
import {
  SPEECH_VOICE_CATEGORIES,
  SPEECH_VOICES_BY_CATEGORY,
  findSpeechVoiceActor,
  findSpeechVoiceCategory,
  getVoicePreviewUrl,
  type SpeechVoiceCategory
} from './options'

const props = withDefaults(
  defineProps<{
    voice: SpeechVoice
    disabled?: boolean
  }>(),
  {
    disabled: false
  }
)

const emit = defineEmits<{
  'update:voice': [SpeechVoice]
}>()

const i18n = useI18n()

const settingsInputCtx = inject(settingsInputCtxKey, null)
const effectiveDisabled = computed(
  () => props.disabled || (settingsInputCtx != null && (settingsInputCtx.disabled || settingsInputCtx.readonly))
)
const compact = computed(() => settingsInputCtx?.iconOnly ?? false)

const dropdownVisible = ref(false)
watch(effectiveDisabled, (disabled) => {
  if (disabled) dropdownVisible.value = false
})

const category = ref<SpeechVoiceCategory>(findSpeechVoiceCategory(props.voice))

const lastVoiceByCategory: Record<SpeechVoiceCategory, SpeechVoice> = {
  male: SPEECH_VOICES_BY_CATEGORY.male[0].value,
  female: SPEECH_VOICES_BY_CATEGORY.female[0].value,
  child: SPEECH_VOICES_BY_CATEGORY.child[0].value
}

watch(
  () => props.voice,
  (v) => {
    const cat = findSpeechVoiceCategory(v)
    category.value = cat
    lastVoiceByCategory[cat] = v
  },
  { immediate: true }
)

const activeVoices = computed(() => SPEECH_VOICES_BY_CATEGORY[category.value])
const selectedVoiceLabel = computed(() => findSpeechVoiceActor(props.voice).label)

function handleSelectCategory(nextCategory: SpeechVoiceCategory) {
  if (category.value === nextCategory) return
  category.value = nextCategory
  emit('update:voice', lastVoiceByCategory[nextCategory])
}

function handleSelectVoice(voiceId: SpeechVoice) {
  lastVoiceByCategory[category.value] = voiceId
  emit('update:voice', voiceId)
  dropdownVisible.value = false
}
</script>

<template>
  <UIDropdown
    v-model:visible="dropdownVisible"
    class="rounded-lg"
    trigger="click"
    placement="bottom-start"
    :disabled="effectiveDisabled"
  >
    <template #trigger>
      <button
        v-radar="{
          name: 'voice-selector',
          desc: 'Click to select voice type and voice'
        }"
        type="button"
        class="group h-8 flex items-center justify-center rounded-md border border-grey-400 bg-grey-100 px-2.5 text-sm text-grey-1000 cursor-pointer hover:bg-grey-300 disabled:cursor-not-allowed disabled:bg-grey-300 disabled:text-grey-600"
        :disabled="effectiveDisabled"
      >
        <span class="inline-flex items-center whitespace-nowrap">
          <span v-if="!compact" class="text-grey-700 group-disabled:text-grey-600">{{
            $t({ zh: '音色：', en: 'Voice:\u00a0' })
          }}</span>
          <span>{{ $t(selectedVoiceLabel) }}</span>
        </span>
      </button>
    </template>

    <div class="flex flex-row gap-2.5 p-3 select-none">
      <div class="flex flex-col border-r border-grey-300 pr-2.5">
        <div class="px-3 pb-1.5 text-xs text-grey-700">
          {{ $t({ zh: '人声类型', en: 'Voice type' }) }}
        </div>
        <ul class="m-0 flex min-w-28 list-none flex-col gap-1 p-0">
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
              <UIIcon v-if="category === item.value" type="check" class="h-4 w-4 flex-none text-primary-main" />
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
              <SoundPlayer :src="getVoicePreviewUrl(item.value, i18n.lang.value)" size="small" class="flex-none" />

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
                <UIIcon v-if="voice === item.value" type="check" class="h-4 w-4 flex-none text-primary-main" />
              </button>
            </div>
          </li>
        </ul>
      </div>
    </div>
  </UIDropdown>
</template>
