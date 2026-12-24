<script setup lang="ts">
import { computed } from 'vue'

import { UIButton } from '@/components/ui'

import { canRemove, type AccountMethod } from './account-method'
import AccountMethodIdentity from './AccountMethodIdentity.vue'

const props = defineProps<{
  en: boolean
  methods: AccountMethod[]
  selectedId: string
  icons: Record<string, string>
}>()

const emit = defineEmits<{ confirm: [] }>()
const selected = computed(() => props.methods.find((method) => method.id === props.selectedId))
const retained = computed(() => props.methods.filter((method) => method.id !== props.selectedId))
const allowed = computed(() => canRemove(props.methods, props.selectedId))
</script>

<template>
  <div class="flex flex-col gap-3 text-left text-base text-text tablet:gap-5">
    <template v-if="selected != null">
      <section class="flex flex-col gap-2">
        <p class="m-0 text-balance">
          {{
            en
              ? 'You won’t be able to sign in this way. Your projects will stay.'
              : '移除后不能再用它登录，作品会保留。'
          }}
        </p>
        <AccountMethodIdentity
          :method="selected"
          :icon="icons[selected.provider]"
          :en="en"
          class="rounded-md bg-grey-200 p-3"
        />
      </section>
      <section v-if="retained.length">
        <details>
          <summary class="cursor-pointer py-2 text-title">
            {{ en ? 'Sign-in methods you’ll keep' : '查看保留的登录方式' }} ({{ retained.length }})
          </summary>
          <ul class="m-0 list-none p-0">
            <li
              v-for="method in retained"
              :key="method.id"
              class="border-t border-grey-400 px-3 py-2 first:border-t-0 first:pt-0 last:pb-0"
            >
              <AccountMethodIdentity :method="method" :icon="icons[method.provider]" :en="en" retained />
            </li>
          </ul>
        </details>
      </section>
    </template>
    <p v-if="!allowed" role="alert" class="m-0">
      {{ en ? 'Sign-in methods have changed. Go back and choose again.' : '登录方式已变更，请返回重新选择。' }}
    </p>
    <UIButton
      type="red"
      size="large"
      class="min-h-[50px] w-full rounded-lg text-xl"
      :disabled="!allowed"
      @click="emit('confirm')"
    >
      {{ en ? 'Remove method' : '确认移除' }}
    </UIButton>
  </div>
</template>
