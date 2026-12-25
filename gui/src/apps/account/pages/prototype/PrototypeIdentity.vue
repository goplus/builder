<script lang="ts">
export type IdentityTone = 'purple' | 'turquoise' | 'yellow' | 'green' | 'blue' | 'red' | 'grey'

const avatarClasses: Record<IdentityTone, string> = {
  purple: 'bg-purple-300 text-purple-700',
  turquoise: 'bg-turquoise-300 text-turquoise-700',
  yellow: 'bg-yellow-100 text-yellow-700',
  green: 'bg-green-100 text-green-700',
  blue: 'bg-blue-100 text-blue-700',
  red: 'bg-red-100 text-red-600',
  grey: 'bg-grey-300 text-grey-800'
}
</script>

<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    heading?: string | null
    platform?: string | null
    name: string
    username?: string | null
    initial: string
    tone?: IdentityTone
    detail?: string | null
    status?: string | null
    centered?: boolean
    plain?: boolean
  }>(),
  {
    heading: null,
    platform: null,
    username: null,
    tone: 'turquoise',
    detail: null,
    status: null,
    centered: false,
    plain: false
  }
)
</script>

<template>
  <section
    class="prototype-identity m-0 w-full"
    :class="plain || centered ? 'px-0 py-2' : 'rounded-lg border border-grey-400 bg-grey-200 px-4 py-3'"
  >
    <h3 v-if="heading != null" class="m-0 mb-2 text-xs font-normal text-grey-800">{{ heading }}</h3>
    <div class="flex min-w-0 items-center gap-3" :class="centered ? 'justify-center' : null">
      <div
        class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xl"
        :class="avatarClasses[props.tone]"
      >
        {{ initial }}
      </div>
      <div class="min-w-0" :class="centered ? null : 'flex-1'">
        <div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1" :class="centered ? 'justify-center' : null">
          <span v-if="platform != null" class="shrink-0 text-grey-1000">{{ platform }}</span>
          <span v-if="platform != null" class="shrink-0 text-hint-1">·</span>
          <span class="break-words text-grey-1000">{{ name }}</span>
          <span v-if="username != null" class="break-words text-sm text-hint-1">@{{ username }}</span>
          <span v-if="status != null" class="text-sm font-medium text-green-600">{{ status }}</span>
        </div>
        <div v-if="detail != null" class="break-words text-sm text-grey-700">{{ detail }}</div>
      </div>
      <slot name="action"></slot>
    </div>
  </section>
</template>
