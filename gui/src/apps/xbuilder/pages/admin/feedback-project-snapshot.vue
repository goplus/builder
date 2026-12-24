<script setup lang="ts">
import { onMounted, onUnmounted } from 'vue'
import { DefaultException } from '@/utils/exception'
import { useI18n } from '@/utils/i18n'
import { composeQuery, useQueryV2 } from '@/utils/query'
import { useRegisterLoading } from '@/utils/readiness'
import { useScopedRouterWithPathParam } from '@/utils/route'
import { usePageTitle } from '@/utils/utils'
import * as feedbackAdminApis from '@/apis/admin/feedback'
import { GameProject } from '@/models/game/project'
import EditorPageQueryOverlay from '@/components/editor/common/EditorPageQueryOverlay.vue'
import { noLocalCache } from '@/components/editor/common/editing'
import { useEditorPageNavigationGuard } from '@/components/editor/common/editor-page-navigation'
import NavbarWrapper from '@/components/navbar/NavbarWrapper.vue'
import EditorNavbar from '@/components/editor/game/navbar/EditorNavbar.vue'
import GameEditorStateProvider from '@/components/editor/game/GameEditorStateProvider.vue'
import GameEditor, { useGameEditor } from '@/components/editor/game/GameEditor.vue'
import GameEditorPageLayout from '@/components/editor/game/GameEditorPageLayout.vue'
import { useCreateGameEditorState } from '@/components/editor/game/editor-state'
import { loadProjectSnapshot, projectSnapshotUrlSchema } from '@/components/feedback/project-snapshot'

const props = defineProps<{
  feedbackID: string
  inEditorPath: string | string[]
}>()

const { t } = useI18n()
const createEditorState = useCreateGameEditorState(noLocalCache)

usePageTitle({ en: 'Project snapshot', zh: '项目快照' })

const inEditorRouter = useScopedRouterWithPathParam('inEditorPath', () => props.inEditorPath)

const editorStateQuery = useQueryV2({
  queryKey: () => [props.feedbackID],
  queryFn: async (ctx) => {
    const feedbackID = props.feedbackID

    ctx.reporter.startAutoReport(1000, { signal: ctx.signal })
    const feedback = await feedbackAdminApis.getFeedback(feedbackID)
    ctx.signal.throwIfAborted()
    const snapshotUrl = projectSnapshotUrlSchema.safeParse(feedback.context?.projectSnapshotUrl)
    if (!snapshotUrl.success)
      throw new DefaultException({
        en: 'No project snapshot is available for this feedback',
        zh: '该反馈没有可用的项目快照'
      })
    const files = await loadProjectSnapshot(snapshotUrl.data, ctx.signal)
    const project = new GameProject()
    project.disposeOnSignal(ctx.signal)
    project.setMetadata({ displayName: t({ en: 'Project snapshot', zh: '项目快照' }) })
    await project.loadFiles(files)
    ctx.signal.throwIfAborted()

    const editorState = createEditorState(project)
    project.addDisposable(editorState)
    editorState.editing.startEditing()
    editorState.syncWithRouter(inEditorRouter)
    ctx.reporter.report(1)
    return editorState
  },
  failureSummaryMessage: { en: 'Failed to load project snapshot', zh: '加载项目快照失败' }
})

const editorState = editorStateQuery.data

const { monaco, initQuery: gameEditorQuery } = useGameEditor('gameEditor')
const initQuery = useQueryV2({
  queryFn: (ctx) =>
    Promise.all([
      composeQuery(ctx, editorStateQuery, [{ en: 'Loading project snapshot...', zh: '加载项目快照中...' }, 2]),
      composeQuery(ctx, gameEditorQuery, [{ en: 'Loading code editor...', zh: '加载代码编辑器中...' }])
    ])
})
useRegisterLoading(initQuery.isLoading)

useEditorPageNavigationGuard(() => editorState.value?.editing ?? null)

function preventDefaultSaveBehavior(event: KeyboardEvent) {
  const { metaKey, ctrlKey, key } = event
  if ((metaKey || ctrlKey) && key.toLowerCase() === 's') event.preventDefault()
}

onMounted(() => {
  window.addEventListener('keydown', preventDefaultSaveBehavior)
})

onUnmounted(() => {
  window.removeEventListener('keydown', preventDefaultSaveBehavior)
})
</script>

<template>
  <EditorPageQueryOverlay :query="initQuery" class="h-full w-full">
    <template #overlay-header>
      <NavbarWrapper />
    </template>
    <GameEditorStateProvider v-if="editorState != null" :key="editorState.key" :state="editorState">
      <GameEditorPageLayout>
        <template #navbar>
          <EditorNavbar />
        </template>
        <GameEditor ref="gameEditor" :monaco="monaco" />
      </GameEditorPageLayout>
    </GameEditorStateProvider>
  </EditorPageQueryOverlay>
</template>
