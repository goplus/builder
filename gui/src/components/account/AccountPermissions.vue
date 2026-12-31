<script lang="ts">
export type AccountPermission = { label: string; added?: boolean }
</script>

<script setup lang="ts">
import AccountStatusTag from './AccountStatusTag.vue'
import AccountSection from './AccountSection.vue'

defineProps<{ title?: string; en: boolean; permissions: AccountPermission[] }>()
</script>

<template>
  <AccountSection :title="title">
    <ul class="m-0 list-none space-y-3 p-0">
      <li
        v-for="permission in permissions"
        :key="permission.label"
        class="relative pl-6 before:absolute before:top-2 before:left-1.5 before:size-1 before:rounded-full before:bg-current"
      >
        {{ permission.label }}
        <AccountStatusTag v-if="permission.added" class="ml-1">{{ en ? 'New' : '新增' }}</AccountStatusTag>
      </li>
    </ul>
  </AccountSection>
</template>
