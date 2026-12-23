<script lang="ts">
import { inject, provide, type InjectionKey } from 'vue'
import { provideEditorContext } from '../common/context'
import type { GameEditorContext } from './editor-state'

const key: InjectionKey<GameEditorContext> = Symbol('game-editor-context')

export function provideGameEditorContext(ctx: GameEditorContext) {
  provideEditorContext(ctx)
  provide(key, ctx)
}

export function useGameEditorContext() {
  const ctx = inject(key)
  if (ctx == null) throw new Error('Missing Game editor context')
  return ctx
}
</script>

<script setup lang="ts">
const props = defineProps<{ context: GameEditorContext }>()
provideGameEditorContext(props.context)
</script>

<template><slot /></template>
