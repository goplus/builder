<script setup lang="ts">
import type { DirectorySession } from './session'
defineProps<{ directory: DirectorySession }>()
</script>
<template>
  <div class="flex items-center gap-3">
    <span class="max-w-48 truncate">{{ directory.name }}</span>
    <span class="text-sm" role="status">
      <template v-if="directory.status.error">{{ $t({ en: 'Sync paused', zh: '同步已暂停' }) }}</template>
      <template v-else-if="directory.status.pending">{{ $t({ en: 'Saving...', zh: '保存中...' }) }}</template>
      <template v-else-if="directory.status.synced">{{
        $t({
          en: `Synced external changes in ${directory.status.synced} file(s)`,
          zh: `已同步 ${directory.status.synced} 个文件的外部修改`
        })
      }}</template>
      <template v-else>{{ $t({ en: 'Saved to directory', zh: '已保存到目录' }) }}</template>
    </span>
  </div>
</template>
