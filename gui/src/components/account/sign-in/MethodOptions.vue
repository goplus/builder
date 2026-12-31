<script setup lang="ts">
import AccountList from '../AccountList.vue'
import AccountButtonGroup from '../AccountButtonGroup.vue'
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

const grouped = computed(() => (props.mode === 'verify' || props.mode === 'add') && props.providers.length > 0)
const showAll = computed(
  () => props.expanded || props.mode === 'verify' || props.providers.length <= (props.mode === 'add' ? 4 : 2)
)
const visible = computed(() => {
  if (showAll.value) return props.providers
  return props.secondary ? props.providers.slice(2) : props.providers.slice(0, 2)
})
</script>

<template>
  <AccountButtonGroup>
    <component :is="grouped ? AccountList : 'ul'" :class="!grouped && 'm-0 flex list-none flex-col gap-[inherit] p-0'">
      <li v-for="(provider, index) in visible" :key="provider.name">
        <slot :provider="provider" :index="index" />
      </li>
      <li v-if="$slots.password && (secondary || showAll)">
        <slot name="password" />
      </li>
    </component>
    <AccountBack v-if="secondary" :disabled="disabled" @click="$emit('back')" />
    <AccountNavButton v-else-if="!showAll" :disabled="disabled" @click="$emit('more')">
      {{ $t({ zh: '更多登录方式', en: 'More sign-in options' }) }}
    </AccountNavButton>
    <slot name="cancel" />
  </AccountButtonGroup>
</template>
