<script setup lang="ts">
import { computed } from 'vue'
import type { IdentityProvider } from '@/apis/account'
import AccountNavButton from './AccountNavButton.vue'
import AccountBack from './AccountBack.vue'

const props = defineProps<{
  providers: IdentityProvider[]
  secondary: boolean
  expanded?: boolean
  mode?: 'login' | 'verify' | 'add'
  disabled?: boolean
}>()
defineEmits<{ more: []; back: [] }>()

const showAll = computed(
  () => props.expanded || props.mode === 'verify' || props.providers.length <= (props.mode === 'add' ? 4 : 2)
)
const visible = computed(() => {
  if (showAll.value) return props.providers
  return props.secondary ? props.providers.slice(2) : props.providers.slice(0, 2)
})
</script>

<template>
  <div class="flex flex-col gap-3">
    <ul class="m-0 flex list-none flex-col p-0" :class="mode === 'verify' || mode === 'add' ? 'gap-3' : 'gap-5'">
      <li v-for="(provider, index) in visible" :key="provider.name">
        <slot :provider="provider" :index="index" />
      </li>
      <li v-if="$slots.password && (secondary || showAll)">
        <slot name="password" />
      </li>
    </ul>
    <AccountBack v-if="secondary" :disabled="disabled" @click="$emit('back')" />
    <AccountNavButton v-else-if="!showAll" :disabled="disabled" @click="$emit('more')">
      {{ $t({ zh: '更多登录方式', en: 'More sign-in options' }) }}
    </AccountNavButton>
  </div>
</template>
