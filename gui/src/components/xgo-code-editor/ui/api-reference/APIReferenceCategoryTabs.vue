<script setup lang="ts">
import { UITooltip } from '@/components/ui'
import type { APICategoryViewInfo } from '.'
import type { SearchState } from './use-api-reference-search'

const props = defineProps<{
  categories: APICategoryViewInfo[]
  activeCategoryId: string | null
  searchState: SearchState | null
}>()

const emit = defineEmits<{ select: [id: string] }>()

function getResultCount(id: string) {
  const group = props.searchState?.data.value?.groups.find((group) => group.id === id)
  return group?.subCategories.reduce((count, category) => count + category.items.length, 0) ?? 0
}
</script>

<template>
  <nav
    v-radar="{ name: 'api-category-list', desc: 'Jump to a snippet category' }"
    class="flex flex-none flex-wrap gap-1 px-3 pb-2"
  >
    <UITooltip v-for="category in categories" :key="category.id" placement="top">
      <template #trigger>
        <button
          v-radar="{
            name: 'api-category',
            label: $t(category.label),
            attrs: { name: category.id },
            desc: searchState?.isLoading.value
              ? $t({ en: 'Searching…', zh: '正在查找…' })
              : searchState?.data.value != null
                ? $t({
                    en: `${getResultCount(category.id)} matching snippets`,
                    zh: `匹配到 ${getResultCount(category.id)} 个代码片段`
                  })
                : ''
          }"
          type="button"
          class="size-7 shrink-0 appearance-none flex items-center justify-center rounded-sm border-none p-0 transition-colors enabled:cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
          :class="
            category.id === activeCategoryId
              ? 'bg-grey-400 text-grey-1000'
              : 'bg-transparent text-grey-800 enabled:hover:bg-grey-300 enabled:active:bg-grey-400'
          "
          :aria-pressed="category.id === activeCategoryId"
          :disabled="searchState != null && (searchState.isLoading.value || getResultCount(category.id) === 0)"
          @click="emit('select', category.id)"
        >
          <!-- eslint-disable-next-line vue/no-v-html -->
          <span class="size-4 [&>svg]:h-full [&>svg]:w-full" v-html="category.icon"></span>
        </button>
      </template>
      {{ $t(category.label) }}
      <template v-if="searchState?.data.value != null"> ({{ getResultCount(category.id) }}) </template>
    </UITooltip>
  </nav>
</template>
