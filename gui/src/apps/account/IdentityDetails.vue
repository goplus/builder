<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from '@/utils/i18n'
import type { BoundIdentity, Identity } from '@/apis/account'
import { previewAvatar } from './profile'

const props = defineProps<{ identity: Identity | BoundIdentity }>()
const { lang } = useI18n()

const displayName = computed(() => {
  const chars = Array.from(props.identity.displayName ?? '')
  return chars.length > 100 ? chars.slice(0, 100).join('') + '...' : chars.join('')
})

const boundAt = computed(() => {
  if (!('boundAt' in props.identity)) return null
  return new Date(props.identity.boundAt).toLocaleString(lang.value, { dateStyle: 'medium', timeStyle: 'medium' })
})
const avatar = computed(() => previewAvatar(props.identity.avatar))
</script>

<template>
  <div class="flex min-w-0 items-center gap-3">
    <div
      class="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-turquoise-200 text-xl font-semibold text-turquoise-700"
    >
      <img v-if="avatar != null" :src="avatar" class="size-full object-cover" alt="" />
      <span v-else>{{ identity.provider.displayName.charAt(0) }}</span>
    </div>
    <div class="min-w-0">
      <div class="flex flex-wrap items-center gap-x-2 font-semibold text-title">
        {{ identity.provider.displayName }}
        <span v-if="!identity.provider.enabled" class="text-sm text-red-600">
          {{ $t({ en: 'Disabled', zh: '已停用' }) }}
        </span>
        <span v-else-if="boundAt != null" class="text-sm text-green-600">
          {{ $t({ en: 'Available', zh: '可用' }) }}
        </span>
      </div>
      <bdi v-if="displayName !== ''" class="line-clamp-2">{{ displayName }}</bdi>
      <div v-if="boundAt != null" class="text-sm text-grey-800">
        {{ $t({ en: `Linked ${boundAt}`, zh: `绑定于 ${boundAt}` }) }}
      </div>
    </div>
  </div>
</template>
