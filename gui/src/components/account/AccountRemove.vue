<script setup lang="ts">
import AccountButtonGroup from './AccountButtonGroup.vue'
import AccountAlert from './AccountAlert.vue'
import { computed } from 'vue'

import AccountButton from './AccountButton.vue'
import { UIIcon } from '@/components/ui'

import { canRemove, type AccountMethod } from './account-method'
import AccountSection from './AccountSection.vue'
import AccountList from './AccountList.vue'
import AccountMethodIdentity from './AccountMethodIdentity.vue'

const props = defineProps<{
  en: boolean
  methods: AccountMethod[]
  expanded?: boolean
  expired?: boolean
  selectedId: string
}>()

const emit = defineEmits<{ confirm: [] }>()
const selected = computed(() => props.methods.find((method) => method.id === props.selectedId))
const retained = computed(() => props.methods.filter((method) => method.id !== props.selectedId))
const allowed = computed(() => canRemove(props.methods, props.selectedId))
</script>

<template>
  <div class="flex flex-col gap-6 text-left text-base text-text">
    <template v-if="selected != null">
      <AccountSection compact :title="en ? 'Third-party account to unlink' : '待解绑的第三方账号'">
        <AccountMethodIdentity :method="selected" :en="en" card />
      </AccountSection>
      <section v-if="retained.length">
        <details :open="expanded" class="group">
          <summary
            class="flex cursor-pointer list-none items-center gap-2 py-2 text-title [&::-webkit-details-marker]:hidden"
          >
            <UIIcon
              type="arrowAlt"
              class="size-5 shrink-0 rotate-90 text-text group-open:rotate-180"
              aria-hidden="true"
            />
            {{ en ? 'Sign-in methods you’ll keep' : '查看保留的登录方式' }} ({{ retained.length }})
          </summary>
          <AccountList>
            <li v-for="method in retained" :key="method.id" class="px-4 py-3">
              <AccountMethodIdentity :method="method" :en="en" retained />
            </li>
          </AccountList>
        </details>
      </section>
    </template>
    <AccountAlert v-if="!allowed" type="error">
      {{ en ? 'Sign-in methods have changed. Go back and choose again.' : '登录方式已变更，请返回重新选择。' }}
    </AccountAlert>
    <AccountButtonGroup>
      <slot v-if="expired" name="expired" />
      <AccountButton v-else danger :disabled="!allowed" @click="emit('confirm')">
        {{ en ? 'Unlink account' : '确认解绑' }}
      </AccountButton>
      <slot name="cancel" />
    </AccountButtonGroup>
  </div>
</template>
