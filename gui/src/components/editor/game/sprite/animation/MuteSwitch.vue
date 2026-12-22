<template>
  <div>
    <UITooltip>
      <template #trigger>
        <button
          v-radar="{ name: 'mute-switch', desc: 'Turn the sound on or off' }"
          type="button"
          class="cursor-pointer h-8 w-8 p-0 flex items-center justify-center rounded-full border border-grey-500 bg-grey-100 text-inherit transition-colors hover:bg-grey-300"
        >
          <UIIcon :type="muted ? 'volumeOff' : 'volumeUp'" />
        </button>
      </template>
      <template #default>
        <div>
          {{ $t({ en: 'Turn on/off sound', zh: '开启/关闭声音' }) }}
        </div>
      </template>
    </UITooltip>
  </div>
</template>
<script setup lang="ts">
import { UIIcon, UITooltip } from '@/components/ui'

defineProps<{
  muted: boolean
}>()
</script>
