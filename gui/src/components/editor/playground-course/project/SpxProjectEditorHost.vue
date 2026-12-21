<script lang="ts">
import type { IScopedRouter, PathSegments } from '@/utils/route'
import type { ILocalCache } from '@/components/editor/common/editing'

// The embedded learner project has no owner, so editing runs in EffectFree mode and never uses the local cache.
const noopLocalCache: ILocalCache = {
  async load() {
    return null
  },
  async save() {},
  async clear() {}
}
</script>

<script setup lang="ts">
/**
 * Hosts the Project Editor for the learner project embedded in a course. It owns the project's `EditorState`, which
 * outlives the editor UI and retains its local path while another course view is active.
 */
import { computed, nextTick, queuePostFlushCb, shallowRef, useTemplateRef, watch } from 'vue'
import { composeQuery, followQuery, useQueryV2 } from '@/utils/query'
import { useRegisterLoading } from '@/utils/readiness'
import GameEditor from '@/components/editor/game/GameEditor.vue'
import { useCreateGameEditorState } from '@/components/editor/game/editor-state'
import EditorPageQueryOverlay from '@/components/editor/common/EditorPageQueryOverlay.vue'
import type { ProjectEditorHostProps } from '.'

const props = defineProps<ProjectEditorHostProps>()

const createEditorState = useCreateGameEditorState(noopLocalCache)

const retainedPath = shallowRef<PathSegments>([])
const editorRouter: IScopedRouter = {
  // While the project is not open, or sits on its transient bare root, the state keeps seeing where the project was
  // (the same array, so it does not react): shown an empty path, it would select its default and navigate there,
  // overtaking the bare-root restoration.
  currentPath: computed(() => {
    const path = props.router.currentPath.value
    return props.active && path.length > 0 ? path : retainedPath.value
  }),
  // Host navigation is dropped while the project is not open, so a selection the state makes on its own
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

const stateQuery = useQueryV2({
  queryFn: async ({ signal }) => {
    const project = props.project
    // Only the project should trigger a new state. Read the current view and path after dependency tracking ends.
    await nextTick()
    signal.throwIfAborted()
    retainedPath.value = props.active ? props.router.currentPath.value : []
    const state = createEditorState(project, { history: props.history })
    // The old editor UI may still reference this state during its unmount.
    signal.addEventListener('abort', () => queuePostFlushCb(() => state.dispose()), { once: true })
    state.editing.startEditing()
    state.syncWithRouter(editorRouter)
    return state
  },
  failureSummaryMessage: { en: 'Failed to initialize project editor', zh: '初始化项目编辑器失败' }
})

const gameEditor = useTemplateRef<InstanceType<typeof GameEditor>>('gameEditor')
const editorQuery = followQuery(() => gameEditor.value?.initQuery)
const initQuery = useQueryV2({
  queryFn: async (ctx) => {
    const [state] = await Promise.all([
      composeQuery(ctx, stateQuery, [{ en: 'Preparing project...', zh: '准备项目中...' }]),
      composeQuery(ctx, editorQuery, [{ en: 'Loading code editor...', zh: '加载代码编辑器中...' }])
    ])
    return state
  }
})
defineExpose({ initQuery })
useRegisterLoading(() => props.active && initQuery.isLoading.value)
</script>

<template>
  <EditorPageQueryOverlay v-show="active" :query="initQuery" class="min-w-0 flex-1">
    <div class="flex min-w-0 flex-1 gap-xl">
      <GameEditor ref="gameEditor" :state="active ? stateQuery.data.value : null" />
    </div>
  </EditorPageQueryOverlay>
</template>
