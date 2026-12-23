<template>
  <GameEditorPageLayout v-if="state != null" :state="state">
    <template #navbar>
      <EditorNavbar :directory="directory" @project-renamed="emit('projectRenamed', $event)" />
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
import type { Metadata, ProjectSerialized } from '@/models/project'
import { GameProject } from '@/models/game/project'
import { useRegisterFeedbackContextCollector } from '@/components/feedback'
import EditorNavbar from '@/components/editor/game/navbar/EditorNavbar.vue'
import GameEditor from '@/components/editor/game/GameEditor.vue'
import { usePrefetchMonaco } from '@/components/editor/game/spx-code-editor'
import { usePublishProject } from '@/components/project/game'
import GameEditorPageLayout from './GameEditorPageLayout.vue'
import { GameEditorState } from './editor-state'
import { useEditorProject } from '../common/use-editor-project'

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

const { directory, projectQuery } = useEditorProject(props, GameProject)
const stateQueryRet = useQueryV2({
  queryFn: async (ctx) => {
    const { project, editing, history } = await composeQuery(ctx, projectQuery)
    ctx.signal.throwIfAborted()
    ;(window as any).project = project // for debug purpose, TODO: remove me
    const state = new GameEditorState(project, editing, history)
    state.disposeOnSignal(ctx.signal)
    state.syncWithRouter(inEditorRouter)
    return state
  },
  failureSummaryMessage: { en: 'Failed to load project', zh: '加载项目失败' }
})

const state = stateQueryRet.data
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
  if (!directory && shouldPublish) {
    const s = await untilNotNull(state)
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
