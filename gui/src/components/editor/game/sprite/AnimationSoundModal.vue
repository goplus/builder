<script setup lang="ts">
import { UIButton, UIFormDialog } from '@/components/ui'

defineProps<{
  visible: boolean
}>()

const emit = defineEmits<{
  resolved: [bindSound: boolean]
  cancelled: []
}>()
</script>

<template>
  <UIFormDialog
    :radar="{
      name: 'animation-sound-modal',
      desc: 'Modal for choosing whether to keep the video sound when applying an animation'
    }"
    size="small"
    :title="$t({ en: `Keep the video's sound?`, zh: '保留视频里的声音？' })"
    :visible="visible"
    @update:visible="emit('cancelled')"
  >
    <div class="text-text">
      {{
        $t({
          en: 'If you keep it, the sound from the selected clip is added to your project and plays with this animation.',
          zh: '保留后，所选片段的声音会添加到项目中，并随此动画播放。'
        })
      }}
    </div>
    <div class="mt-6 flex justify-end gap-xl">
      <UIButton
        v-radar="{ name: 'apply-without-sound-button', desc: 'Apply the animation without the video sound' }"
        type="neutral"
        @click="emit('resolved', false)"
      >
        {{ $t({ en: 'Apply without sound', zh: '不带声音采用' }) }}
      </UIButton>
      <UIButton
        v-radar="{ name: 'apply-with-sound-button', desc: 'Apply the animation with the video sound' }"
        type="primary"
        @click="emit('resolved', true)"
      >
        {{ $t({ en: 'Apply with sound', zh: '带声音采用' }) }}
      </UIButton>
    </div>
  </UIFormDialog>
</template>
