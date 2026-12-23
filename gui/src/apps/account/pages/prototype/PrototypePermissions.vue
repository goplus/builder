<script setup lang="ts">
withDefaults(defineProps<{ extra?: boolean; product?: string }>(), { extra: false, product: 'XAtom' })
</script>

<template>
  <section class="flex flex-col gap-2 rounded-lg border border-grey-400 bg-grey-200 px-4 py-3">
    <strong class="text-base font-semibold text-title">{{ product }} 请求以下权限：</strong>
    <ul class="m-0 flex list-none flex-col gap-1 p-0 text-sm text-text">
      <li class="flex items-start gap-2">
        <span class="mt-0.5 shrink-0 text-lg/4 text-grey-900" aria-hidden="true">•</span><span>查看你的账号资料</span>
      </li>
      <li v-if="extra" class="flex items-start gap-2">
        <span class="mt-0.5 shrink-0 text-lg/4 text-grey-900" aria-hidden="true">•</span><span>修改你的账号资料</span>
      </li>
    </ul>
  </section>
</template>
