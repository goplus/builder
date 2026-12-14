<script lang="ts">
function getSpxEffectImage(name: string) {
  return new URL(`./${name}.png`, import.meta.url).href
}
</script>

<script lang="ts" setup>
import { computed } from 'vue'

import { effectKinds } from '@/utils/spx'
import { UIBlockItem, UIBlockItemTitle, UIImg } from '@/components/ui'

const props = defineProps<{ name: string }>()

const item = computed(() => {
  const findItem = effectKinds.find(({ name }) => name === props.name)
  if (!findItem) {
    throw new Error(`${props.name} is not a defined effect kind`)
  }
  return findItem
})
</script>

<template>
  <UIBlockItem size="medium">
    <UIImg class="mt-0.5 mb-1 h-10 w-10" :src="getSpxEffectImage(item.name)" />
    <UIBlockItemTitle size="medium" :title="$t(item.text)">
      {{ $t(item.text) }}
    </UIBlockItemTitle>
  </UIBlockItem>
</template>
