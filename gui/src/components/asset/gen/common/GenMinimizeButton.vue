<script setup lang="ts">
import { UIButton, UITooltip } from '@/components/ui'

const emit = defineEmits<{
  click: []
}>()
</script>

<template>
  <UITooltip>
    {{
      $t({
        zh: '收起弹窗，任务将在后台继续进行，可随时查看',
        en: 'Minimize the popup, the task will continue in the background and can be viewed at any time'
      })
    }}
    <template #trigger>
      <UIButton
        v-radar="{ name: 'minimize', desc: 'Click to minimize the generation modal' }"
        type="secondary"
        size="large"
        @click="emit('click')"
      >
        {{ $t({ en: 'Minimize', zh: '收起' }) }}
      </UIButton>
    </template>
  </UITooltip>
</template>
