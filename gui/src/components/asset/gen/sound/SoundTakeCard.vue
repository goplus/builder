<script setup lang="ts">
import { computed } from 'vue'
import { useAudioDuration } from '@/utils/audio'
import { useFileUrl } from '@/utils/file'
import type { File } from '@/models/common/file'
import { UICornerIcon, UISoundItem } from '@/components/ui'
import SoundPlayer from '@/components/editor/game/stage/sound/SoundPlayer.vue'
import GenLoading from '../common/GenLoading.vue'

const props = withDefaults(
  defineProps<{
    name: string
    file: File | null
    selectable?: boolean
    active?: boolean
    disabled?: boolean
  }>(),
  {
    selectable: true,
    active: false,
    disabled: false
  }
)

const emit = defineEmits<{
  select: []
}>()

const isReady = computed(() => props.file != null)
const canSelect = computed(() => isReady.value && props.selectable && !props.disabled)
const [audioSrc] = useFileUrl(() => props.file)
const { formattedDuration } = useAudioDuration(() => audioSrc.value)
</script>

<template>
  <UISoundItem
    v-radar="{
      name: 'sound-candidate-item',
      desc: isReady ? 'Generated sound item' : 'Sound is being generated',
      attrs: { name }
    }"
    class="sound-take-card focus-visible:outline-2 focus-visible:outline-primary-main"
    :name="isReady ? name : ''"
    :duration="isReady ? formattedDuration : ''"
    :selectable="canSelect ? { selected: active } : false"
    :role="canSelect ? 'button' : undefined"
    :tabindex="canSelect ? 0 : undefined"
    :aria-pressed="canSelect ? active : undefined"
    @click="canSelect && emit('select')"
    @keydown.enter.prevent="canSelect && emit('select')"
    @keydown.space.prevent="canSelect && emit('select')"
  >
    <template v-if="file != null" #player>
      <SoundPlayer :src="audioSrc" size="large" :class="{ 'pointer-events-none opacity-60': disabled }" />
    </template>
    <UICornerIcon v-if="isReady && active" type="check" />
    <GenLoading :visible="!isReady" cover compact />
  </UISoundItem>
</template>
