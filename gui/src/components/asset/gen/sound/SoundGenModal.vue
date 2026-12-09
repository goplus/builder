<script lang="ts">
const CANDIDATE_COUNT = 4
</script>

<script setup lang="ts">
import { computed, markRaw, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useMessageHandle } from '@/utils/exception'
import { useI18n } from '@/utils/i18n'
import { enrichSoundSettings } from '@/apis/aigc'
import { fromBlob } from '@/models/common/file'
import { ensureValidSoundName } from '@/models/spx/common/asset-name'
import { getProjectSettings } from '@/models/spx/gen/common'
import type { SpxProject } from '@/models/spx/project'
import { Sound } from '@/models/spx/sound'
import { UIButton, UIModal, UIModalClose, useConfirmDialog } from '@/components/ui'
import EnrichableSubmitButton from '../common/EnrichableSubmitButton.vue'
import LayoutWithPreview from '../common/LayoutWithPreview.vue'
import SettingsInput from '../common/SettingsInput.vue'
import leftBottomBgUrl from '../common/phase-settings-left-bottom-bg.png'
import rightTopBgUrl from '../common/phase-settings-right-top-bg.png'
import SoundTakeCard from './SoundTakeCard.vue'
import { derivePromptBaseName, useSoundPreviewPlayer } from './audio-preview'
import { enrichDemoSoundSettings, generateSoundTakes, shouldUseSoundDemo, type Sample } from './samples'

const props = withDefaults(
  defineProps<{
    visible: boolean
    project?: SpxProject | null
  }>(),
  {
    project: null
  }
)

const emit = defineEmits<{
  resolved: [Sound]
  cancelled: []
}>()

const i18n = useI18n()
const { t } = i18n
const confirm = useConfirmDialog()

const description = ref('')
const enrichedName = ref('')
const enriched = ref(false)
const enriching = ref(false)
const generating = ref(false)
const results = ref<Array<Sample | null>>([])
const selected = ref<number | null>(null)

let enrichController: AbortController | null = null
let generateController: AbortController | null = null

const selectedSample = computed(() => (selected.value == null ? null : results.value[selected.value] ?? null))
const disabled = computed(() => generating.value || adopting.value)
const submitDisabled = computed(() => disabled.value || enriching.value || description.value.trim() === '')

function handleUpdateDescription(nextValue: string) {
  description.value = nextValue
  if (nextValue.trim() === '') {
    enriched.value = false
    enrichedName.value = ''
  }
}

function takeCardName(index: number) {
  const fallback = t({ zh: '声音', en: 'sound' })
  const base =
    enrichedName.value.trim() !== '' ? enrichedName.value.trim() : derivePromptBaseName(description.value, fallback)
  return `${base} ${index + 1}`
}

const { playing, playingProgress, startPlayback, stopPlayback } = useSoundPreviewPlayer<number>()

function isTakePlaying(index: number) {
  return playing.value === index
}

async function playTake(index: number) {
  const sample = results.value[index]
  if (sample == null) return
  await startPlayback(sample.blob, sample.seconds, index)
}

function selectTake(index: number) {
  if (results.value[index] == null || adopting.value) return
  selected.value = index
}

function abortActiveWork() {
  enrichController?.abort()
  enrichController = null
  enriching.value = false

  generateController?.abort()
  generateController = null
  generating.value = false
}

const handleEnrich = useMessageHandle(
  async () => {
    const trimmed = description.value.trim()
    if (trimmed === '' || disabled.value || enriching.value) return

    enrichController?.abort()
    const controller = new AbortController()
    enrichController = controller
    enriching.value = true

    try {
      const enrichedSettings = shouldUseSoundDemo(props.project)
        ? await enrichDemoSoundSettings(trimmed, i18n.lang.value, controller.signal)
        : await enrichSoundSettings(
            trimmed,
            {
              name: enrichedName.value,
              description: trimmed
            },
            props.project != null ? getProjectSettings(props.project) : undefined,
            i18n.lang.value,
            controller.signal
          )
      if (controller.signal.aborted) return
      description.value = enrichedSettings.description
      enrichedName.value = enrichedSettings.name
      enriched.value = true
    } finally {
      if (enrichController === controller) {
        enrichController = null
        enriching.value = false
      }
    }
  },
  { zh: '丰富声音细节失败', en: 'Failed to enrich sound details' }
).fn

const generate = useMessageHandle(
  async () => {
    const trimmed = description.value.trim()
    if (trimmed === '' || adopting.value || enriching.value) return

    stopPlayback()

    generateController?.abort()
    const controller = new AbortController()
    generateController = controller
    generating.value = true
    selected.value = null
    results.value = Array.from({ length: CANDIDATE_COUNT }, () => null)

    try {
      await generateSoundTakes(
        {
          kind: 'sound',
          prompt: trimmed
        },
        CANDIDATE_COUNT,
        controller.signal,
        (index, sample) => {
          if (controller.signal.aborted) return
          results.value[index] = markRaw(sample)
        },
        { demo: shouldUseSoundDemo(props.project) }
      )
    } catch (error) {
      if (controller.signal.aborted) return
      results.value = []
      selected.value = null
      throw error
    } finally {
      if (generateController === controller) {
        generateController = null
        generating.value = false
      }
    }
  },
  { zh: '生成声音失败', en: 'Failed to generate sounds' }
).fn

function handleInputKeydown(event: KeyboardEvent) {
  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
    event.preventDefault()
    if (submitDisabled.value) return
    if (enriched.value) {
      generate()
    } else {
      handleEnrich()
    }
  }
}

const { fn: adopt, isLoading: adopting } = useMessageHandle(
  async () => {
    const sample = selectedSample.value
    const index = selected.value
    if (sample == null || index == null) return

    stopPlayback()
    const name = ensureValidSoundName(takeCardName(index), props.project)
    const ext = sample.blob.type === 'audio/mpeg' ? 'mp3' : 'wav'
    const file = fromBlob(`${name}.${ext}`, sample.blob)
    const sound = await Sound.create(name, file)

    abortActiveWork()
    emit('resolved', sound)
  },
  { zh: '创建声音失败', en: 'Failed to create sound' }
)

const close = useMessageHandle(
  async () => {
    if (adopting.value) return
    stopPlayback()

    const hasUnsavedWork =
      enriching.value || generating.value || results.value.length > 0 || description.value.trim() !== ''
    if (hasUnsavedWork) {
      await confirm({
        title: t({ zh: '退出声音生成？', en: 'Exit sound generation?' }),
        content: t({
          zh: '退出后，这次的描述和已生成的声音都不会保存。',
          en: "If you exit, your description and any sounds generated here won't be saved."
        }),
        confirmText: t({ zh: '退出', en: 'Exit' })
      })
    }

    abortActiveWork()
    emit('cancelled')
  },
  { zh: '关闭窗口失败', en: 'Failed to close the window' }
).fn

onBeforeUnmount(() => {
  abortActiveWork()
})

const bodyRef = ref<HTMLElement | null>(null)

watch(
  () => props.visible,
  async (visible) => {
    if (!visible) return
    await nextTick()
    const textarea = bodyRef.value?.querySelector('textarea')
    if (textarea instanceof HTMLTextAreaElement) {
      textarea.focus({ preventScroll: true })
    }
  },
  { immediate: true, flush: 'post' }
)

const backdropStyle = {
  backgroundImage: `url(${leftBottomBgUrl}), url(${rightTopBgUrl})`
}
</script>

<template>
  <UIModal
    style="width: 1076px; height: min(800px, calc(100dvh - 32px))"
    :visible="visible"
    :radar="{ name: 'sound-generation-modal', desc: 'Modal for sound generation' }"
    aria-labelledby="sound-generation-title"
    mask-closable
    @update:visible="close"
  >
    <header class="flex-none h-14 flex items-center justify-between border-b border-grey-400 px-6">
      <h2 id="sound-generation-title" class="text-xl text-title">
        {{ $t({ zh: '生成声音', en: 'Sound Generator' }) }}
      </h2>
      <UIModalClose class="close" @click="close" />
    </header>

    <main
      ref="bodyRef"
      v-radar="{ name: 'sound-generation', desc: 'Interface for generating and selecting sounds' }"
      class="sound-gen-body flex-[1_1_0] min-h-0 flex flex-col items-stretch"
      :style="backdropStyle"
      @keydown="handleInputKeydown"
    >
      <LayoutWithPreview :has-preview="false">
        <SettingsInput
          v-radar="{
            name: 'sound-generation-settings',
            desc: 'Enter a sound description, or enrich details to generate sounds'
          }"
          :description="description"
          :enrichable="true"
          :enriching="enriching"
          :disabled="disabled"
          @update:description="handleUpdateDescription"
          @enrich="handleEnrich"
        >
          <template #submit>
            <EnrichableSubmitButton
              :radar="{ name: 'submit', desc: 'Click to generate sounds' }"
              :enriched="enriched"
              :enriching="enriching"
              :disabled="submitDisabled"
              :loading="generating"
              @enrich="handleEnrich"
              @submit="generate"
            >
              {{
                results.length > 0 && !generating
                  ? $t({ zh: '重新生成', en: 'Regenerate' })
                  : $t({ zh: '生成', en: 'Generate' })
              }}
            </EnrichableSubmitButton>
          </template>
        </SettingsInput>

        <div class="min-h-42.5">
          <section
            v-if="results.length > 0"
            v-radar="{ name: 'sound-selector', desc: 'Selector for choosing from generated sounds' }"
            class="flex flex-col items-center gap-3"
          >
            <ul class="m-0 flex list-none flex-nowrap items-center content-center justify-center gap-2 p-0">
              <li v-for="(sample, index) in results" :key="index">
                <SoundTakeCard
                  :name="takeCardName(index)"
                  :sample="sample"
                  :active="selected === index"
                  :playing="isTakePlaying(index)"
                  :progress="isTakePlaying(index) ? playingProgress : 0"
                  :disabled="adopting"
                  :play="() => playTake(index)"
                  @select="selectTake(index)"
                  @stop="stopPlayback"
                />
              </li>
            </ul>

            <p class="text-center text-xs text-hint-2">
              <template v-if="generating">
                <span role="status">{{ $t({ zh: '正在生成声音...', en: 'Generating sounds...' }) }}</span>
              </template>
              <template v-else>
                {{
                  $t({
                    zh: '选择你最喜欢的一个声音，或者重新生成。',
                    en: 'Select the sound you like the most, or generate new ones.'
                  })
                }}
              </template>
            </p>
          </section>
        </div>
      </LayoutWithPreview>

      <footer class="w-full flex-none flex items-center justify-end gap-4 px-6 py-5">
        <UIButton
          v-radar="{ name: 'use', desc: 'Use the selected sound in the project' }"
          type="primary"
          size="large"
          :loading="adopting"
          :disabled="selectedSample == null"
          @click="adopt"
        >
          {{ $t({ zh: '采用', en: 'Use' }) }}
        </UIButton>
      </footer>
    </main>
  </UIModal>
</template>

<style scoped>
.sound-gen-body {
  background-position:
    left bottom,
    right -50px;
  background-repeat: no-repeat, no-repeat;
  background-size:
    520px auto,
    180px auto;
}
</style>
