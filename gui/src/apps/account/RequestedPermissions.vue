<script setup lang="ts">
import type { LocaleMessage } from '@/utils/i18n'

defineProps<{ appName: string; scope: string }>()

const permissions: Record<string, LocaleMessage> = {
  'account:user:read': { en: 'View your account profile', zh: '查看你的账号资料' },
  'account:user:write': { en: 'Edit your account profile', zh: '修改你的账号资料' }
}
</script>

<template>
  <section class="rounded-md bg-primary-100 px-4 py-3 text-grey-1000">
    <div class="font-semibold">
      {{ $t({ en: `${appName} requests permission to:`, zh: `${appName} 请求以下权限：` }) }}
    </div>
    <ul class="mt-1 mb-0 list-disc pl-5">
      <li v-for="item in scope.split(' ')" :key="item">
        {{ permissions[item] != null ? $t(permissions[item]) : item }}
      </li>
    </ul>
  </section>
</template>
