<template>
  <main
    v-radar="{ name: 'item-detail', desc: `Detail view of the selected item \u0022${name}\u0022`, attrs: { name } }"
    class="min-w-0 flex-[1_1_0] flex flex-col gap-5 rounded-br-lg bg-grey-200 px-5 py-6"
  >
    <slot name="header">
      <h4 class="flex items-center justify-center gap-1">
        <AssetName>{{ name }}</AssetName>
        <UIIcon
          v-radar="{ name: 'rename-button', desc: 'Click to rename the selected item' }"
          class="cursor-pointer text-grey-900 transition-colors hover:text-grey-800 active:text-grey-1000"
          :title="$t({ en: 'Rename', zh: '重命名' })"
          type="edit"
          @click="emit('rename')"
        />
      </h4>
    </slot>
    <slot></slot>
  </main>
</template>

<script setup lang="ts">
import { UIIcon } from '@/components/ui'
import AssetName from '@/components/asset/AssetName.vue'

defineProps<{
  name: string
}>()

const emit = defineEmits<{
  rename: []
}>()
</script>
