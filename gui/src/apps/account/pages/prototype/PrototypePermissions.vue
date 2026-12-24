<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import { UIIcon } from '@/components/ui'

const props = defineProps<{ permissions: readonly string[] }>()
const expanded = ref(false)
const listId = useId()
const maxVisible = 2
const canExpand = computed(() => props.permissions.length > maxVisible)
const visiblePermissions = computed(() => (expanded.value ? props.permissions : props.permissions.slice(0, maxVisible)))

watch(
  () => props.permissions,
  () => {
    expanded.value = false
  }
)
</script>

<template>
  <div class="flex flex-col gap-1">
    <ul :id="listId" class="m-0 flex max-h-28 list-none flex-col gap-1 overflow-y-auto p-0 pr-1">
      <li v-for="permission in visiblePermissions" :key="permission" class="flex items-start gap-2">
        <span class="shrink-0 text-lg/5 text-grey-900" aria-hidden="true">•</span>
        <span class="text-[13px]/5 text-grey-900">{{ permission }}</span>
      </li>
    </ul>
    <a
      v-if="canExpand"
      href="#"
      class="inline-flex w-fit items-center gap-1 text-xs text-hint-2 no-underline hover:text-primary-600"
      :aria-expanded="expanded"
      :aria-controls="listId"
      @click.prevent="expanded = !expanded"
    >
      {{ expanded ? '收起' : '更多' }}
      <UIIcon type="arrowDown" class="h-3 w-3" :class="expanded ? 'rotate-180' : null" />
    </a>
  </div>
</template>
