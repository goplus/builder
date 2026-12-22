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
  <div class="flex flex-col gap-5 text-left text-base text-text">
    <template v-if="selected != null">
      <section class="flex flex-col gap-2">
        <h2 class="m-0 text-xl text-title">{{ en ? 'To remove' : '将移除' }}</h2>
        <AccountMethodIdentity
          :method="selected"
          :icon="icons[selected.provider]"
          :en="en"
          class="rounded-md bg-grey-200 p-3"
        />
      </section>
      <section v-if="retained.length" class="flex flex-col gap-2">
        <h2 class="m-0 text-xl text-title">{{ en ? 'To keep' : '将保留' }}</h2>
        <ul class="m-0 list-none p-0">
          <li
            v-for="method in retained"
            :key="method.id"
            class="border-t border-grey-400 px-3 py-2 first:border-t-0 first:pt-0 last:pb-0"
          >
            <AccountMethodIdentity :method="method" :icon="icons[method.provider]" :en="en" retained />
          </li>
        </ul>
      </section>
    </template>
    <p v-if="!allowed" role="alert" class="m-0">
      {{ en ? 'Sign-in methods have changed. Go back and choose again.' : '登录方式已变更，请返回重新选择。' }}
    </p>
    <UIButton type="red" size="large" class="w-full" :disabled="!allowed" @click="emit('confirm')">
      {{ en ? 'Remove method' : '确认移除' }}
    </UIButton>
  </div>
</template>
