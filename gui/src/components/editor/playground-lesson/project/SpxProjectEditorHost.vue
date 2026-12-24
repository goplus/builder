<script setup lang="ts">
/**
 * Hosts the Project Editor for the learner project embedded in a lesson. It owns the project's `GameEditorState`, which
 * outlives the editor UI and retains its local path while another lesson view is active.
 */
import { computed, nextTick, queuePostFlushCb, shallowRef, watch } from 'vue'
import type { IScopedRouter, PathSegments } from '@/utils/route'
import { composeQuery, useQueryV2 } from '@/utils/query'
import { useRegisterLoading } from '@/utils/readiness'
import { noLocalCache } from '@/components/editor/common/editing'
import GameEditorStateProvider from '@/components/editor/game/GameEditorStateProvider.vue'
import GameEditor, { useGameEditor } from '@/components/editor/game/GameEditor.vue'
import { useCreateGameEditorState } from '@/components/editor/game/editor-state'
import EditorPageQueryOverlay from '@/components/editor/common/EditorPageQueryOverlay.vue'
import type { ProjectEditorHostProps } from '.'

const props = defineProps<ProjectEditorHostProps>()

const createEditorState = useCreateGameEditorState(noLocalCache)

const retainedPath = shallowRef<PathSegments>([])
const editorRouter: IScopedRouter = {
  // While the project is not open, or sits on its transient bare root, the editor state keeps seeing where the project was
  // (the same array, so it does not react): shown an empty path, it would select its default and navigate there,
  // overtaking the bare-root restoration.
  currentPath: computed(() => {
    const path = props.router.currentPath.value
    return props.active && path.length > 0 ? path : retainedPath.value
  }),
  // Host navigation is dropped while the project is not open, so a selection the editor state makes on its own
  // (e.g. after the selected sprite was deleted) cannot take the route away from the document the author is looking at.
  push: (path, options) => {
    retainedPath.value = path
    if (!props.active) return Promise.resolve()
    return props.router.push(path, {
      replace: options?.replace || props.router.currentPath.value.length === 0
    })
  }
}

watch(
  [() => props.active, () => props.router.currentPath.value],
  ([active, path]) => {
    if (!active) return
    if (path.length > 0) retainedPath.value = path
    else if (retainedPath.value.length > 0) void props.router.push(retainedPath.value, { replace: true })
  },
  { immediate: true }
)

const editorStateQuery = useQueryV2({
  queryFn: async ({ signal }) => {
    const project = props.project
    // Only the project should trigger a new editor state. Read the current view and path after dependency tracking ends.
    await nextTick()
    signal.throwIfAborted()
    retainedPath.value = props.active ? props.router.currentPath.value : []
    const editorState = createEditorState(project, { history: props.history })
    // The old editor UI may still reference this editor state during its unmount.
    signal.addEventListener('abort', () => queuePostFlushCb(() => editorState.dispose()), { once: true })
    editorState.editing.startEditing()
    editorState.syncWithRouter(editorRouter)
    return editorState
  },
  failureSummaryMessage: { en: 'Failed to initialize project editor', zh: '初始化项目编辑器失败' }
})

const { monaco, initQuery: editorQuery } = useGameEditor('gameEditor')
const initQuery = useQueryV2({
  queryFn: async (ctx) => {
    const [editorState] = await Promise.all([
      composeQuery(ctx, editorStateQuery, [{ en: 'Preparing project...', zh: '准备项目中...' }]),
      composeQuery(ctx, editorQuery, [{ en: 'Loading code editor...', zh: '加载代码编辑器中...' }])
    ])
    return editorState
  }
})
const editorState = editorStateQuery.data
defineExpose({ initQuery })
useRegisterLoading(() => props.active && initQuery.isLoading.value)
</script>

<template>
  <EditorPageQueryOverlay v-show="active" :query="initQuery" class="min-w-0 flex-1">
    <div class="flex min-w-0 flex-1 gap-xl">
      <GameEditorStateProvider v-if="active && editorState != null" :key="editorState.key" :state="editorState">
        <GameEditor ref="gameEditor" :monaco="monaco" />
      </GameEditorStateProvider>
    </div>
  </EditorPageQueryOverlay>
</template>
