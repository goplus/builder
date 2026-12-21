<script setup lang="ts">
import EditorPageLayout from '@/components/common/EditorPageLayout.vue'
</script>

<template>
  <EditorPageLayout class="min-h-full">
    <slot name="navbar" />
    <main class="flex min-w-0 flex-[1_1_0] gap-xl p-4 pt-2">
      <slot />
    </main>
  </EditorPageLayout>
</template>
