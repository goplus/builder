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
import { untilNotNull, usePageTitle } from '@/utils/utils'
import { useScopedRouterWithPathParam } from '@/utils/route'
import type { CloudProjectData } from '@/models/common/cloud'
import { GameProject } from '@/models/game/project'
import { useRegisterFeedbackContextCollector } from '@/components/feedback'
import { useSignedIn } from '@/stores/user'
import EditorNavbar from '@/components/editor/game/navbar/EditorNavbar.vue'
import GameEditor from '@/components/editor/game/GameEditor.vue'
import { usePrefetchMonaco } from '@/components/editor/game/spx-code-editor'
import { usePublishProject } from '@/components/project/game'
import { useEditorPageNavigationGuard } from '../common/editor-page-navigation'
import GameEditorPageLayout from './GameEditorPageLayout.vue'
import { EditingMode, useCreateEditing } from '../common/editing'
import { History } from '../common/history'
import { GameEditorState } from './editor-state'

const props = defineProps<{
  projectData: CloudProjectData
  ownerNameInput: string
  projectNameInput: string
  inEditorPath: string | string[]
}>()
const emit = defineEmits<{ projectRenamed: [project: ProjectIdentifier] }>()

const router = useRouter()
const inEditorRouter = useScopedRouterWithPathParam('inEditorPath', () => props.inEditorPath)

usePrefetchMonaco()
const signedIn = useSignedIn()
const createEditing = useCreateEditing()
const stateQueryRet = useQueryV2({
  queryKey: () => [props.projectData.record.id],
  queryFn: async (ctx) => {
    const { signal } = ctx
    signal.throwIfAborted()
    const project = new GameProject()
    project.disposeOnSignal(signal)
    ;(window as any).project = project // for debug purpose, TODO: remove me
    project.setKey('project:' + props.projectData.record.id)
    const editing = createEditing(project, props.projectData)
    project.addDisposable(editing)
    const state = new GameEditorState(project, editing, new History(project, editing.mutex), signedIn)
    project.addDisposable(state)
    await editing.loadProject(ctx)
    editing.startEditing()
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
useRegisterFeedbackContextCollector({
  collect() {
    const editor = state.value
    if (editor == null) return null
    return {
      project: editor.project,
      cloudRecord: editor.cloudRecord,
      outputs: editor.runtime.outputSnapshot,
      codeEditor: gameEditorQuery.data.value
    }
  }
})
const initQuery = useQueryV2({
  queryFn: (ctx) =>
    Promise.all([
      composeQuery(ctx, stateQueryRet, [{ en: 'Loading project...', zh: '加载项目中...' }, 2]),
      composeQuery(ctx, gameEditorQuery, [{ en: 'Loading code editor...', zh: '加载代码编辑器中...' }])
    ])
})
defineExpose({ initQuery })

const publishProject = usePublishProject()

onMounted(async () => {
  // `?publish`
  const currentRoute = router.currentRoute.value
  const { publish, ...restQuery } = currentRoute.query
  const shouldPublish = publish !== undefined // Vue Router returns `publish: null` for `?publish`
  if (shouldPublish) {
    const s = await untilNotNull(state)
    try {
      if (s.editing.mode === EditingMode.AutoSave) await publishProject(s.project, s.editing, s.history)
    } finally {
      router.replace({ query: restQuery }) // Remove `publish` from query
    }
  }
})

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
