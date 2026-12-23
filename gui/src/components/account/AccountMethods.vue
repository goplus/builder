<script setup lang="ts">
import { computed } from 'vue'

import AccountButton from '@/components/account/AccountButton.vue'
import { spacingTextZh } from '@/utils/utils'
import { UIButton, UIIcon } from '@/components/ui'
import AccountAvatar from '@/components/account/sign-in/AccountAvatar.vue'

import { canRemove, type AccountMethod } from './account-method'
import AccountName from './AccountName.vue'
import AccountMethodIdentity from './AccountMethodIdentity.vue'

const props = withDefaults(
  defineProps<{
    en: boolean
    methods: AccountMethod[]
    icons: Record<string, string>
    name: string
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
      <AccountAvatar :src="avatarUrl" class="size-10" />
      <div class="min-w-0 flex-1 [overflow-wrap:anywhere]">
        <AccountName class="text-xl text-title" :text="name" />
        <AccountName class="text-sm text-grey-900" :text="'@' + username" />
      </div>
      <UIButton type="neutral" class="min-h-10 flex-none px-3 tablet:min-h-8 tablet:px-4" @click="emit('logout')">{{
        en ? 'Sign out' : '退出登录'
      }}</UIButton>
    </div>

    <p v-if="!methods.length" class="m-0 text-center text-base">
      {{ en ? 'No third-party sign-in methods linked yet.' : '还没有绑定第三方登录方式。' }}
    </p>
    <template v-else>
      <ul class="m-0 list-none p-0">
        <li
          v-for="method in methods"
          :key="method.id"
          class="border-b border-grey-400 px-3 py-3 first:pt-0 tablet:px-4"
        >
          <AccountMethodIdentity v-slot="{ label }" :method="method" :en="en" :icon="icons[method.provider]">
            <UIButton
              type="neutral"
              class="min-h-10 flex-none px-3 tablet:min-h-8 tablet:px-4"
              :disabled="!canRemove(methods, method.id)"
              :aria-label="en ? 'Remove ' + label : spacingTextZh('移除' + label)"
              @click="emit('remove', method.id)"
              >{{ en ? 'Remove' : '移除' }}</UIButton
            >
          </AccountMethodIdentity>
        </li>
      </ul>
      <p v-if="enabledCount <= 1" class="m-0 text-center text-sm text-balance text-grey-900">
        {{
          en
            ? 'You need to keep at least one active third-party sign-in method.'
            : '请至少保留一种可用的第三方登录方式。'
        }}
      </p>
    </template>
    <AccountButton v-if="canAdd" primary @click="emit('add')">
      <UIIcon type="plus" class="size-5 shrink-0" />
      <span :class="en ? '-translate-y-px' : 'translate-y-px'">{{ en ? 'Add a sign-in method' : '添加登录方式' }}</span>
    </AccountButton>
  </div>
</template>
