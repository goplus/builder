<script setup lang="ts">
import { computed } from 'vue'
import type { PhaseState } from '@/models/game/gen/common'
import { UIButton, UIIcon, UITooltip } from '@/components/ui'

const props = defineProps<{
  status: PhaseState<unknown>['status']
  /** Number of the viewed version, `null` if nothing has been generated for it. */
  version: number | null
  canPrevious: boolean
  canNext: boolean
  canDiscard: boolean
  canApply: boolean
  applying: boolean
}>()

const emit = defineEmits<{
  previous: []
  next: []
  discard: []
  apply: []
}>()

const label = computed(() => {
  if (props.status === 'failed') return { en: 'Generation failed', zh: '生成失败' }
  if (props.status === 'running') return { en: 'Generating...', zh: '生成中...' }
  if (props.version == null) return { en: 'Not generated', zh: '未生成' }
  return { en: `Version ${props.version}`, zh: `第 ${props.version} 版` }
})
</script>

<template>
  <div class="flex h-8 w-full flex-none items-center justify-between gap-4">
    <div class="flex items-center gap-2">
      <UITooltip>
        {{ $t({ en: 'Previous version', zh: '上一版' }) }}
        <template #trigger>
          <UIButton
            v-radar="{ name: 'previous-version', desc: 'Show the previous version' }"
            type="white"
            shape="square"
            size="medium"
            class="flex-none"
            :disabled="!canPrevious"
            @click="emit('previous')"
          >
            <template #icon><UIIcon type="angleLeft" class="size-4" /></template>
          </UIButton>
        </template>
      </UITooltip>
      <span class="min-w-16 text-center text-base text-text tabular-nums whitespace-nowrap" aria-live="polite">
        {{ $t(label) }}
      </span>
      <UITooltip>
        {{ $t({ en: 'Next version', zh: '下一版' }) }}
        <template #trigger>
          <UIButton
            v-radar="{ name: 'next-version', desc: 'Show the next version' }"
            type="white"
            shape="square"
            size="medium"
            class="flex-none"
            :disabled="!canNext"
            @click="emit('next')"
          >
            <template #icon><UIIcon type="angleLeft" class="size-4 rotate-180" /></template>
          </UIButton>
        </template>
      </UITooltip>
    </div>
    <div class="flex items-center gap-2">
      <UIButton
        v-radar="{ name: 'discard-results', desc: 'Discard generated versions' }"
        type="white"
        size="medium"
        class="flex-none border-transparent! bg-transparent"
        :disabled="!canDiscard"
        @click="emit('discard')"
      >
        {{ $t({ en: 'Discard', zh: '放弃' }) }}
      </UIButton>
      <UIButton
        v-radar="{ name: 'finish-generation', desc: 'Apply the viewed version' }"
        type="primary"
        size="medium"
        :disabled="!canApply"
        :loading="applying"
        @click="emit('apply')"
      >
        {{ $t({ en: 'Apply', zh: '采用' }) }}
      </UIButton>
    </div>
  </div>
</template>
