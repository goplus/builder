<script setup lang="ts">
import { ref, watchPostEffect } from 'vue'
import { usePopupReady } from '@/components/ui/utils'

defineProps<{ isNew: boolean }>()
const value = defineModel<string>('value', { required: true })

const inputRef = ref<HTMLInputElement | HTMLTextAreaElement | null>(null)
const popupReady = usePopupReady()
watchPostEffect(() => {
  if (popupReady.value) inputRef.value?.focus({ preventScroll: true })
})
</script>

<template>
  <input
    v-if="isNew"
    ref="inputRef"
    v-model="value"
    v-radar="{ name: 'local-edit-instruction', desc: 'Describe the change at the selected point' }"
    class="h-8 min-w-0 flex-1 border-none bg-transparent px-2.5 font-main text-sm text-text outline-none placeholder:text-hint-2"
    :placeholder="$t({ en: 'Describe the change here', zh: '描述这里的修改' })"
    @keydown.enter="($event as KeyboardEvent).isComposing && $event.preventDefault()"
  />
  <textarea
    v-else
    ref="inputRef"
    v-model="value"
    v-radar="{ name: 'local-edit-instruction', desc: 'Describe the change at the selected point' }"
    class="block h-16 w-full resize-none border-none bg-transparent p-0 font-main text-sm text-text outline-none placeholder:text-hint-2"
    :placeholder="$t({ en: 'Describe the change here', zh: '描述这里的修改' })"
  ></textarea>
</template>
