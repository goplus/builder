<script setup lang="ts">
import { UIIcon } from '@/components/ui'
withDefaults(defineProps<{ extra?: boolean; product?: string }>(), { extra: false, product: 'XAtom' })
</script>

<template>
  <section class="flex flex-col gap-3 rounded-lg border border-grey-400 bg-grey-200 p-4">
    <div class="flex items-center gap-3">
      <span
        class="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-purple-200 text-lg font-semibold text-purple-700"
        >X</span
      >
      <div>
        <h3 class="m-0 text-base font-semibold text-title">{{ product }}</h3>
        <p class="m-0 mt-0.5 text-xs text-hint-1">请求访问你的 XBuilder 账号</p>
      </div>
    </div>
    <ul class="m-0 flex list-none flex-col gap-3 p-0 text-sm text-text">
      <li class="flex items-start gap-2">
        <UIIcon type="check" class="mt-0.5 h-4 w-4 shrink-0 text-turquoise-700" /><span>查看你的账号资料</span>
      </li>
      <li v-if="extra" class="flex items-start gap-2">
        <UIIcon type="check" class="mt-0.5 h-4 w-4 shrink-0 text-turquoise-700" /><span>修改你的账号资料</span
        ><span class="ml-auto shrink-0 rounded bg-yellow-200 px-1.5 py-0.5 text-xs text-yellow-700">新增</span>
      </li>
    </ul>
  </section>
</template>
