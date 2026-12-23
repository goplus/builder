<template>
  <GameEditorPageLayout>
    <template #navbar>
      <EditorNavbar
        :project="context?.project ?? null"
        :context="context"
        @project-renamed="emit('projectRenamed', $event)"
      />
    </template>
    <GameEditor ref="gameEditor" :context="context" />
  </GameEditorPageLayout>
</template>

<script setup lang="ts">
import { useRegisterFeedbackContextProvider } from '@/components/feedback'
import { onMounted, onUnmounted, useTemplateRef } from 'vue'
import { useRouter } from 'vue-router'
import type { ProjectIdentifier } from '@/utils/project-route'
import { composeQuery, followQuery, useQueryV2 } from '@/utils/query'
import { untilNotNull, usePageTitle } from '@/utils/utils'
import { useScopedRouterWithPathParam } from '@/utils/route'
import { isCloudProject, type EditorProjectData } from '../project-editor'
import { GameProject } from '@/models/game/project'
import EditorNavbar from '@/components/editor/game/navbar/EditorNavbar.vue'
import GameEditor from '@/components/editor/game/GameEditor.vue'
import { usePublishProject } from '@/components/project/game'
import { useEditorPageNavigationGuard } from '../common/editor-page-navigation'
import GameEditorPageLayout from './GameEditorPageLayout.vue'
import { noLocalCache } from '../common/editing'
import { useCreateGameEditorContext } from './editor-state'

const props = defineProps<{
  projectData: EditorProjectData
  ownerNameInput?: string
  projectNameInput?: string
  inEditorPath: string | string[]
}>()
const emit = defineEmits<{ projectRenamed: [project: ProjectIdentifier] }>()

const router = useRouter()
const inEditorRouter = useScopedRouterWithPathParam('inEditorPath', () => props.inEditorPath)

const createEditorContext = useCreateGameEditorContext(isCloudProject(props.projectData) ? undefined : noLocalCache)
const contextQuery = useQueryV2({
  queryKey: () => [props.projectData.metadata.id],
  queryFn: async (ctx) => {
    const { signal } = ctx
    signal.throwIfAborted()
    const project = new GameProject()
    project.disposeOnSignal(signal)
    ;(window as any).project = project // for debug purpose, TODO: remove me
    const context = createEditorContext(project)
    project.addDisposable(context.state)
    project.addDisposable(context.editing)
    if (isCloudProject(props.projectData)) await context.editing.loadProject(props.projectData, ctx)
    else await project.load(props.projectData)
    context.editing.startEditing()
    context.state.syncWithRouter(inEditorRouter)
    return context
  },
  failureSummaryMessage: { en: 'Failed to load project', zh: '加载项目失败' }
})

const context = contextQuery.data
useEditorPageNavigationGuard(() => context.value?.editing ?? null)
usePageTitle(() => {
  const displayName = context.value?.project.displayName ?? props.projectData.metadata.displayName
  return {
    en: `Edit ${displayName}`,
    zh: `编辑 ${displayName}`
  }
})

const gameEditor = useTemplateRef<InstanceType<typeof GameEditor>>('gameEditor')
const gameEditorQuery = followQuery(() => gameEditor.value?.initQuery)
useRegisterFeedbackContextProvider(() => {
  const editor = context.value
  if (editor == null) return null
  return {
    signal: editor.editing.getSignal(),
    collect: () => ({
      project: editor.project,
      outputs: editor.state.runtime.outputSnapshot,
      codeEditor: gameEditorQuery.data.value
    })
  }
})
const initQuery = useQueryV2({
  queryFn: (ctx) =>
    Promise.all([
      composeQuery(ctx, contextQuery, [{ en: 'Loading project...', zh: '加载项目中...' }, 2]),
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
  if (shouldPublish && isCloudProject(props.projectData)) {
    const s = await untilNotNull(context)
    publishProject(s.project, s.editing).finally(() => {
      router.replace({ query: restQuery }) // Remove `publish` from query
    })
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
