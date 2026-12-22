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
      desc: 'Modal for choosing whether to bind sound when applying an animation'
    }"
    size="small"
    :title="$t({ en: 'Bind animation sound?', zh: '绑定动画声音？' })"
    :visible="visible"
    @update:visible="emit('cancelled')"
  >
    <div class="text-text">
      {{
        $t({
          en: "Binding saves the selected clip's sound to the project and plays it with this animation.",
          zh: '绑定后会将所选片段的声音保存到项目，并随此动画播放。'
        })
      }}
    </div>
    <div class="mt-6 flex justify-end gap-xl">
      <UIButton
        v-radar="{ name: 'apply-muted-button', desc: 'Apply the animation without binding sound' }"
        type="neutral"
        @click="emit('resolved', false)"
      >
        {{ $t({ en: 'Apply muted', zh: '静音采用' }) }}
      </UIButton>
      <UIButton
        v-radar="{ name: 'bind-sound-button', desc: 'Bind sound to the animation and apply it' }"
        type="primary"
        @click="emit('resolved', true)"
      >
        {{ $t({ en: 'Bind sound and apply', zh: '绑定声音并采用' }) }}
      </UIButton>
    </div>
  </UIFormDialog>
</template>
