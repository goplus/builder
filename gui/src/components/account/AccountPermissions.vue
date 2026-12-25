<script lang="ts">
export type AccountPermission = { label: string; added?: boolean }
</script>

<script setup lang="ts">
import AccountSection from './AccountSection.vue'

defineProps<{ title: string; en: boolean; permissions: AccountPermission[] }>()
</script>

<template>
  <AccountSection :title="title">
    <ul class="m-0 list-disc space-y-3 pl-5">
      <li v-for="permission in permissions" :key="permission.label">
        {{ permission.label }}
        <span
          v-if="permission.added"
          class="ml-1 inline-block rounded-sm bg-primary-100 px-2 text-sm text-primary-700"
          >{{ en ? 'New' : '新增' }}</span
        >
      </li>
    </ul>
  </AccountSection>
</template>
