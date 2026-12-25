<script setup lang="ts">
import { computed, ref } from 'vue'

import AccountButton from '@/components/account/AccountButton.vue'
import { spacingTextZh } from '@/utils/utils'
import { UIButton, UIIcon } from '@/components/ui'
import AccountSection from '@/components/account/AccountSection.vue'
import AccountSummary from '@/components/account/AccountSummary.vue'

import { canRemove, type AccountMethod } from './account-method'
import AccountMethodIdentity from './AccountMethodIdentity.vue'

const props = withDefaults(
  defineProps<{
    en: boolean
    methods: AccountMethod[]
    name: string
    avatarUrl?: string | null
    username: string
    userId?: string
    initialPage?: number
    loadFailed?: boolean
    canAdd?: boolean
  }>(),
  { canAdd: true, avatarUrl: null, userId: '', initialPage: undefined }
)

const emit = defineEmits<{ retry: []; add: []; remove: [id: string]; logout: [] }>()
const enabledCount = computed(() => props.methods.filter((method) => method.enabled).length)
const page = ref(props.initialPage ?? 1)
const pageSize = 5
const pages = computed(() => Math.ceil(props.methods.length / pageSize))
const visible = computed(() =>
  props.initialPage ? props.methods.slice((page.value - 1) * pageSize, page.value * pageSize) : props.methods
)
</script>

<template>
  <div class="flex flex-col gap-6 text-left text-text">
    <AccountSection :title="en ? 'Current XBuilder Account' : '当前 XBuilder 账号'">
      <AccountSummary :user-id="userId" :name="name" :username="username" :avatar-url="avatarUrl">
        <UIButton type="neutral" class="min-h-10 flex-none px-3 tablet:min-h-8 tablet:px-4" @click="emit('logout')">{{
          en ? 'Sign out' : '退出登录'
        }}</UIButton>
      </AccountSummary>
    </AccountSection>
    <AccountSection :title="en ? 'Linked third-party accounts' : '已绑定的第三方账号'">
      <slot name="linked-notice" />
      <template v-if="loadFailed">
        <p role="alert">{{ en ? 'Could not load linked accounts.' : '无法加载已绑定的账号。' }}</p>
        <AccountButton @click="emit('retry')">{{ en ? 'Retry' : '重试' }}</AccountButton>
      </template>
      <p v-else-if="!methods.length" class="m-0 text-center text-base">
        {{ en ? 'No third-party accounts linked yet.' : '还没有绑定第三方账号。' }}
      </p>
      <template v-else>
        <ul class="m-0 list-none p-0">
          <li
            v-for="method in visible"
            :key="method.id"
            class="border-b border-grey-400 px-3 py-3 first:pt-0 tablet:px-4"
          >
            <AccountMethodIdentity v-slot="{ label }" :method="method" :en="en">
              <UIButton
                type="neutral"
                class="min-h-10 flex-none px-3 tablet:min-h-8 tablet:px-4"
                :disabled="!canRemove(methods, method.id)"
                :aria-label="en ? 'Unlink ' + label : spacingTextZh('解绑' + label)"
                @click="emit('remove', method.id)"
                >{{ en ? 'Unlink' : '解绑' }}</UIButton
              >
            </AccountMethodIdentity>
          </li>
        </ul>
        <div v-if="initialPage && pages > 1" class="flex items-center justify-center gap-3">
          <UIButton type="neutral" :disabled="page === 1" @click="page--">{{ en ? 'Previous' : '上一页' }}</UIButton>
          <span>{{ page }} / {{ pages }}</span>
          <UIButton type="neutral" :disabled="page === pages" @click="page++">{{ en ? 'Next' : '下一页' }}</UIButton>
        </div>
        <p v-if="enabledCount <= 1" class="m-0 text-center text-sm text-balance text-grey-900">
          {{
            en
              ? 'You need to keep at least one active third-party sign-in method.'
              : '请至少保留一种可用的第三方登录方式。'
          }}
        </p>
      </template>
    </AccountSection>
    <AccountButton v-if="canAdd" primary @click="emit('add')">
      <UIIcon type="plus" class="size-5 shrink-0" />
      <span :class="en ? '-translate-y-px' : 'translate-y-px'">{{
        en ? 'Link a third-party account' : '绑定第三方账号'
      }}</span>
    </AccountButton>
  </div>
</template>
