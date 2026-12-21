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
    name?: string
    file?: File | null
    loading?: boolean
    selectable?: boolean
    active?: boolean
    disabled?: boolean
  }>(),
  {
    name: '',
    file: null,
    loading: false,
    selectable: true,
    active: false,
    disabled: false
  }
)

const emit = defineEmits<{
  select: []
}>()

const [audioSrc, fileLoading] = useFileUrl(() => props.file)
const { formattedDuration } = useAudioDuration(() => audioSrc.value)
const isLoading = computed(() => props.loading || props.file == null || fileLoading.value)
const canSelect = computed(() => !isLoading.value && props.selectable && !props.disabled)
</script>

<template>
  <UISoundItem
    v-radar="{
      name: 'sound-candidate-item',
      desc: isLoading ? 'Sound is being generated' : 'Generated sound item',
      attrs: { name }
    }"
    class="sound-take-card"
    :name="isLoading ? '' : name"
    :duration="isLoading ? '' : formattedDuration"
    :selectable="canSelect ? { selected: active } : false"
    @click="canSelect && emit('select')"
  >
    <template v-if="!isLoading" #player>
      <span :inert="disabled" :class="{ 'opacity-60': disabled }">
        <SoundPlayer :src="audioSrc" size="large" />
      </span>
    </template>
    <UICornerIcon v-if="canSelect && active" type="check" />
    <GenLoading :visible="isLoading" cover compact />
  </UISoundItem>
</template>
