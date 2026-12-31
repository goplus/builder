<script lang="ts">
import { inject } from 'vue'
import type { ComputedRef, InjectionKey } from 'vue'
import GenStateFailed from './GenStateFailed.vue'

const genResultSelectorCompactKey: InjectionKey<ComputedRef<boolean>> = Symbol('gen-result-selector-compact')
const genResultSelectorDisabledKey: InjectionKey<ComputedRef<boolean>> = Symbol('gen-result-selector-disabled')

export function useGenResultSelectorCompact(): ComputedRef<boolean> {
  const compact = inject(genResultSelectorCompactKey, null)
  if (compact == null) throw new Error('genResultSelectorCompactKey should be provided')
  return compact
}

export function useGenResultSelectorDisabled(): ComputedRef<boolean> {
  const disabled = inject(genResultSelectorDisabledKey, null)
  if (disabled == null) throw new Error('genResultSelectorDisabledKey should be provided')
  return disabled
}
</script>

<script setup lang="ts">
import { computed, provide, ref } from 'vue'
import { useContentSize } from '@/utils/dom'
import type { File } from '@/models/common/file'
import type { PhaseState } from '@/models/game/gen/common'

const props = withDefaults(
  defineProps<{
    state: PhaseState<File[]>
    selected: number | null
    disabled?: boolean
    /** Leaves the failed state, `null` if there is nothing to go back to. */
    back?: (() => void) | null
  }>(),
  {
    disabled: false,
    back: null
  }
)

const emit = defineEmits<{
  select: [number]
}>()

const wrapperRef = ref<HTMLElement | null>(null)
const wrapperSize = useContentSize(wrapperRef)

const compactThreshold = 550
const compact = computed(() => {
  const width = wrapperSize.value?.width
  if (width == null) return false
  return width < compactThreshold
})

provide(genResultSelectorCompactKey, compact)
provide(
  genResultSelectorDisabledKey,
  computed(() => props.disabled)
)

function handleSelect(index: number) {
  if (props.disabled) return
  emit('select', index)
}
</script>

<template>
  <div
    v-if="state.status !== 'initial'"
    ref="wrapperRef"
    v-radar="{ name: 'gen-result-selector', desc: 'Selector for choosing from generated results' }"
    class="flex flex-col items-center gap-3"
  >
    <ul class="m-0 list-none flex flex-nowrap items-center content-center justify-center gap-2 p-0">
      <template v-if="state.status === 'running'">
        <template v-for="idx in 4" :key="idx">
          <slot name="loading-item" :index="idx"></slot>
        </template>
      </template>
      <GenStateFailed v-else-if="state.status === 'failed'" :state-failed="state" :back="back"></GenStateFailed>
      <template v-else>
        <template v-for="(option, idx) in state.result ?? []" :key="idx">
          <slot
            name="item"
            :file="option"
            :index="idx"
            :active="selected === idx"
            :on-click="() => handleSelect(idx)"
          ></slot>
        </template>
      </template>
    </ul>

    <p class="text-center text-xs text-hint-2">
      <slot name="tip"></slot>
    </p>
  </div>
</template>
