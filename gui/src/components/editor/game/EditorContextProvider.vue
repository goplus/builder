<template>
  <slot></slot>
</template>

<script lang="ts">
import { useAppProvide, useAppInject } from '@/utils/app-state'
import type { EditorState } from './editor-state'

// TODO: consider merging EditorCtx with EditorState, since EditorState already contains all the data in EditorCtx and more.
export type EditorCtx = {
  project: GameProject
  state: EditorState
}

const editorCtxKey: InjectionKey<EditorCtx> = Symbol('editor-ctx')

/** Provide an editor context value, which will take effect globally */
function provideGlobalEditorCtx(ctx: EditorCtx) {
  useAppProvide(editorCtxKey, ctx)
}

/** Provide a local editor context value, which will override the global one in the current component subtree */
export function provideLocalEditorCtx(ctx: EditorCtx) {
  provide(editorCtxKey, ctx)
}

export function useEditorCtxRef() {
  return useAppInject(editorCtxKey)
}

export function useEditorCtx() {
  const localCtx = inject(editorCtxKey, null)
  if (localCtx != null) return localCtx
  const ctxRef = useAppInject(editorCtxKey)
  if (ctxRef.value == null) throw new Error('useEditorCtx should be called inside of editor')
  return ctxRef.value
}
</script>

<script setup lang="ts">
import { inject, provide, type InjectionKey } from 'vue'
import type { GameProject } from '@/models/game/project'
import { computedShallowReactive } from '@/utils/utils'

const props = defineProps<{
  project: GameProject
  state: EditorState
}>()

const editorCtx = computedShallowReactive<EditorCtx>(() => ({
  project: props.project,
  state: props.state
}))

provideGlobalEditorCtx(editorCtx)
</script>
