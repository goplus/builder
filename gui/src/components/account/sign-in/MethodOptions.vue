<script setup lang="ts">
import { computed } from 'vue'
import type { IdentityProvider } from '@/apis/account'
import { UIIcon } from '@/components/ui'
import AccountBack from './AccountBack.vue'

const props = defineProps<{
  providers: IdentityProvider[]
  secondary: boolean
  mode?: 'login' | 'verify' | 'add'
  disabled?: boolean
}>()
defineEmits<{ more: []; back: [] }>()

const showAll = computed(() => props.providers.length <= (props.mode === 'add' ? 4 : 2))
const visible = computed(() => {
  if (showAll.value) return props.providers
  return props.secondary ? props.providers.slice(2) : props.providers.slice(0, 2)
})
</script>

<template>
  <div class="flex flex-col gap-3">
    <ul class="m-0 flex list-none flex-col gap-5 p-0">
      <li v-for="(provider, index) in visible" :key="provider.name">
        <slot :provider="provider" :index="index" />
      </li>
      <li v-if="$slots.password && (secondary || showAll)">
        <slot name="password" />
      </li>
    </ul>
    <AccountBack v-if="secondary" :disabled="disabled" @click="$emit('back')" />
    <button
      v-else-if="!showAll"
      type="button"
      :disabled="disabled"
      class="link-boring flex min-h-10 w-full cursor-pointer items-center justify-center gap-1 border-none bg-transparent p-0 text-base enabled:not-hover:not-active:text-text disabled:cursor-not-allowed disabled:text-disabled-text"
      @click="$emit('more')"
    >
      {{
        mode === 'verify'
          ? $t({ zh: '更多验证方式', en: 'More verification options' })
          : $t({ zh: '更多登录方式', en: 'More sign-in options' })
      }}
      <UIIcon type="arrowRightSmall" />
    </button>
  </div>
</template>
