<script setup lang="ts">
import { computed } from 'vue'

import { UIButton } from '@/components/ui'
import AccountAvatar from '@/components/account/sign-in/AccountAvatar.vue'

import { canRemove, type AccountMethod } from './account-method'
import AccountMethodIdentity from './AccountMethodIdentity.vue'

const props = withDefaults(
  defineProps<{
    en: boolean
    methods: AccountMethod[]
    icons: Record<string, string>
    name: string
    avatar: string
    avatarUrl?: string | null
    username: string
    canAdd?: boolean
  }>(),
  { canAdd: true, avatarUrl: null }
)

const emit = defineEmits<{ add: []; remove: [id: string]; logout: [] }>()
const enabledCount = computed(() => props.methods.filter((method) => method.enabled).length)
</script>

<template>
  <div class="flex flex-col gap-5 text-left text-text">
    <div class="flex items-center gap-3 rounded-md bg-primary-100 p-3 tablet:p-4">
      <AccountAvatar :src="avatarUrl" :initial="avatar" class="size-10" />
      <div class="min-w-0 flex-1 [overflow-wrap:anywhere]">
        <div class="text-xl text-title">{{ name }}</div>
        <div class="text-sm text-grey-900">@{{ username }}</div>
      </div>
      <UIButton type="white" class="flex-none" @click="emit('logout')">{{ en ? 'Sign out' : '退出登录' }}</UIButton>
    </div>

    <p v-if="!methods.length" class="m-0 text-center text-base">
      {{ en ? 'No third-party sign-in methods linked yet.' : '还没有绑定第三方登录方式。' }}
    </p>
    <template v-else>
      <ul class="m-0 list-none p-0">
        <li v-for="method in methods" :key="method.id" class="border-b border-grey-400 py-3 first:pt-0">
          <AccountMethodIdentity v-slot="{ label }" :method="method" :en="en" :icon="icons[method.provider]">
            <UIButton
              type="white"
              class="flex-none"
              :disabled="!canRemove(methods, method.id)"
              :aria-label="(en ? 'Remove ' : '移除 ') + label"
              @click="emit('remove', method.id)"
              >{{ en ? 'Remove' : '移除' }}</UIButton
            >
          </AccountMethodIdentity>
        </li>
      </ul>
      <p v-if="enabledCount <= 1" class="m-0 text-sm text-grey-900">
        {{
          en
            ? 'You need to keep at least one active third-party sign-in method.'
            : '至少要保留一种可用的第三方登录方式。'
        }}
      </p>
    </template>
    <UIButton v-if="canAdd" type="primary" icon="plus" size="large" class="w-full" @click="emit('add')">
      {{ en ? 'Add a sign-in method' : '添加登录方式' }}
    </UIButton>
  </div>
</template>
