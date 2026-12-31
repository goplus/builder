<template>
  <GameEditorPageLayout v-if="state != null" :state="state">
    <template #navbar>
      <EditorNavbar @project-renamed="emit('projectRenamed', $event)" />
    </template>
    <GameEditor ref="gameEditor" />
  </GameEditorPageLayout>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, useTemplateRef } from 'vue'
import { useRouter } from 'vue-router'
import type { ProjectIdentifier } from '@/utils/project-route'
import { composeQuery, followQuery, useQueryV2 } from '@/utils/query'
import { usePageTitle } from '@/utils/utils'
import { useScopedRouterWithPathParam } from '@/utils/route'
import type { Metadata, ProjectSerialized } from '@/models/project'
import { createDefaultProject } from '@/components/project/game/default-project'
import { GameProject } from '@/models/game/project'
import EditorNavbar from '@/components/editor/game/navbar/EditorNavbar.vue'
import { useCreateGameEditorState } from '@/components/editor/game/GameEditorStateProvider.vue'
import GameEditor from '@/components/editor/game/GameEditor.vue'
import { usePrefetchMonaco } from '@/components/editor/game/spx-code-editor'
import { useEditorPageNavigationGuard } from '../common/editor-page-navigation'
import { useRegisterGameEditorFeedbackContextCollector } from './feedback'
import GameEditorPageLayout from './GameEditorPageLayout.vue'

const props = defineProps<{
  projectData: ProjectSerialized<Metadata> | null
  ownerNameInput: string
  projectNameInput: string
  inEditorPath: string | string[]
}>()
const emit = defineEmits<{ projectRenamed: [project: ProjectIdentifier] }>()

const router = useRouter()
const inEditorRouter = useScopedRouterWithPathParam('inEditorPath', () => props.inEditorPath)

usePrefetchMonaco()

const createEditorState = useCreateGameEditorState()
const stateQueryRet = useQueryV2({
  queryKey: () => [props.projectData?.metadata.id ?? '~demo/assets'],
  queryFn: async (ctx) => {
    const { signal } = ctx
    signal.throwIfAborted()
    const project =
      props.projectData == null ? await createDefaultProject(undefined, props.projectNameInput, []) : new GameProject()
    project.disposeOnSignal(signal)
    ;(window as any).project = project // for debug purpose, TODO: remove me
    const state = createEditorState(project)
    project.addDisposable(state)
    if (props.projectData != null) await state.editing.loadProject(props.projectData, ctx)
    signal.throwIfAborted()
    state.editing.startEditing()
    // Consume the one-shot flag before syncing the editor path. Closing the dialog must not navigate.
    const { query, hash } = router.currentRoute.value
    const { publish, ...restQuery } = query
    if (publish !== undefined) {
      await router.replace({ query: restQuery, hash })
      signal.throwIfAborted()
      state.requestPublish()
    }
    state.syncWithRouter(inEditorRouter)
    return state
  },
  failureSummaryMessage: { en: 'Failed to load project', zh: '加载项目失败' }
})

const state = stateQueryRet.data
useEditorPageNavigationGuard(() => state.value?.editing ?? null)
usePageTitle(() => {
  const displayName = state.value?.project.displayName ?? props.projectNameInput
  return {
    en: `Edit ${displayName}`,
    zh: `编辑 ${displayName}`
  }
})

const gameEditor = useTemplateRef<InstanceType<typeof GameEditor>>('gameEditor')
const gameEditorQuery = followQuery(() => gameEditor.value?.initQuery)
useRegisterGameEditorFeedbackContextCollector(state, gameEditorQuery.data)
const initQuery = useQueryV2({
  queryFn: (ctx) =>
    Promise.all([
      composeQuery(ctx, stateQueryRet, [{ en: 'Loading project...', zh: '加载项目中...' }, 2]),
      composeQuery(ctx, gameEditorQuery, [{ en: 'Loading code editor...', zh: '加载代码编辑器中...' }])
    ])
})
defineExpose({ initQuery })

function preventDefaultSaveBehavior(event: KeyboardEvent) {
  const { metaKey, ctrlKey, key } = event
  // command/ctrl + s
  if ((metaKey || ctrlKey) && key.toLowerCase() === 's') {
    event.preventDefault()
  }
}

onMounted(() => {
  window.addEventListener('keydown', preventDefaultSaveBehavior)
})

onUnmounted(() => {
  window.removeEventListener('keydown', preventDefaultSaveBehavior)
})
</script>
