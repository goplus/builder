<script setup lang="ts">
withDefaults(
  defineProps<{
    heading?: string | null
    platform?: string | null
    name: string
    username?: string | null
    initial: string
    tone?: 'purple' | 'turquoise'
  }>(),
  { heading: null, platform: null, username: null, tone: 'turquoise' }
)
</script>

<template>
  <section class="w-full rounded-md bg-grey-300 px-4 py-3">
    <h3 v-if="heading != null" class="m-0 mb-2 text-xs font-medium text-grey-800">{{ heading }}</h3>
    <div class="flex min-w-0 items-center gap-3">
      <div
        class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xl"
        :class="tone === 'purple' ? 'bg-purple-300 text-purple-700' : 'bg-turquoise-300 text-turquoise-700'"
      >
        {{ initial }}
      </div>
      <div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <span v-if="platform != null" class="shrink-0 text-grey-1000">{{ platform }}</span>
        <span v-if="platform != null" class="shrink-0 text-hint-1">·</span>
        <span class="break-words text-grey-1000">{{ name }}</span>
        <span v-if="username != null" class="break-words text-sm text-hint-1">@{{ username }}</span>
      </div>
    </div>
  </section>
</template>
