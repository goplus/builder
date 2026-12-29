<script setup lang="ts">
import { inject } from 'vue'
import type { LocaleMessage } from '@/utils/i18n'
import { settingsInputCtxKey } from '../common/SettingsInput.vue'

defineProps<{
  label: LocaleMessage
  text: LocaleMessage
}>()

const settingsInputCtx = inject(settingsInputCtxKey)
if (settingsInputCtx == null) throw new Error('settingsInputCtxKey should be provided')
</script>

<template>
  <button
    type="button"
    class="group h-8 flex items-center justify-center rounded-md border border-grey-400 bg-grey-100 px-2.5 text-sm text-grey-1000 cursor-pointer hover:bg-grey-300 disabled:cursor-not-allowed disabled:bg-grey-300 disabled:text-grey-600"
  >
    <span class="inline-flex items-center whitespace-nowrap">
      <span v-if="!settingsInputCtx.iconOnly" class="text-grey-700 group-disabled:text-grey-600">{{
        $t({ zh: `${label.zh}：`, en: `${label.en}:\u00a0` })
      }}</span>
      <span>{{ $t(text) }}</span>
    </span>
  </button>
</template>
