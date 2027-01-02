<script setup lang="ts">
import { onMounted, onUnmounted, useTemplateRef } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'

import { DefaultException } from '@/utils/exception'
import { useI18n } from '@/utils/i18n'
import { composeQuery, followQuery, useQueryV2 } from '@/utils/query'
import { useRegisterLoading } from '@/utils/readiness'
import { useScopedRouterWithPathParam } from '@/utils/route'
import { usePageTitle } from '@/utils/utils'
import * as feedbackAdminApis from '@/apis/admin/feedback'
import { FS } from '@/models/common/fs'
import { defaultProjectMetadata } from '@/models/project'
import { GameProject } from '@/models/game/project'
import { useConfirmDialogWithResult } from '@/components/ui'
import EditorPageQueryOverlay from '@/components/editor/common/EditorPageQueryOverlay.vue'
import NavbarWrapper from '@/components/navbar/NavbarWrapper.vue'
import EditorNavbar from '@/components/editor/game/navbar/EditorNavbar.vue'
import { useCreateGameEditorState } from '@/components/editor/game/GameEditorStateProvider.vue'
import GameEditor from '@/components/editor/game/GameEditor.vue'
import { usePrefetchMonaco } from '@/components/editor/game/spx-code-editor'
import GameEditorPageLayout from '@/components/editor/game/GameEditorPageLayout.vue'
import { loadProjectSnapshot, projectSnapshotUrlSchema } from '@/components/feedback/project-snapshot'

const props = defineProps<{
  feedbackID: string
  inEditorPath: string | string[]
}>()

const { t } = useI18n()
const confirm = useConfirmDialogWithResult()
usePrefetchMonaco()

const createEditorState = useCreateGameEditorState()

usePageTitle({ en: 'Project snapshot', zh: '项目快照' })

const inEditorRouter = useScopedRouterWithPathParam('inEditorPath', () => props.inEditorPath)

const stateQueryRet = useQueryV2({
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
    const project = new GameProject(new FS())
    project.disposeOnSignal(ctx.signal)
    // TODO: Consider submitting project metadata alongside files in feedback snapshots.
    const metadata = { ...defaultProjectMetadata, displayName: t({ en: 'Project snapshot', zh: '项目快照' }) }
    await project.load({ metadata, files })
    ctx.signal.throwIfAborted()

    const state = createEditorState(project)
    state.disposeOnSignal(ctx.signal)
    state.editing.init()
    state.syncWithRouter(inEditorRouter)
    ctx.reporter.report(1)
    return state
  },
  failureSummaryMessage: { en: 'Failed to load project snapshot', zh: '加载项目快照失败' }
})

const state = stateQueryRet.data

const gameEditor = useTemplateRef<InstanceType<typeof GameEditor>>('gameEditor')
const gameEditorQuery = followQuery(() => gameEditor.value?.initQuery)
const initQuery = useQueryV2({
  queryFn: (ctx) =>
    Promise.all([
      composeQuery(ctx, stateQueryRet, [{ en: 'Loading project snapshot...', zh: '加载项目快照中...' }, 2]),
      composeQuery(ctx, gameEditorQuery, [{ en: 'Loading code editor...', zh: '加载代码编辑器中...' }])
    ])
})
useRegisterLoading(initQuery.isLoading)

onBeforeRouteLeave(() => {
  if (state.value?.editing.dirty !== true) return true
  return confirm({
    title: t({ en: 'Leave editor', zh: '离开编辑器' }),
    content: t({
      en: 'Project edits will not be saved if you leave now. Are you sure to leave?',
      zh: '若现在离开，对项目的修改将不会被保存。确定要离开吗？'
    }),
    cancelText: t({ en: 'Keep editing', zh: '继续编辑' }),
    confirmText: t({ en: 'Leave', zh: '离开' })
  })
})

function handleBeforeUnload(event: BeforeUnloadEvent) {
  if (state.value?.editing.dirty === true) event.preventDefault()
}

function preventDefaultSaveBehavior(event: KeyboardEvent) {
  const { metaKey, ctrlKey, key } = event
  if ((metaKey || ctrlKey) && key.toLowerCase() === 's') event.preventDefault()
}

onMounted(() => {
  window.addEventListener('beforeunload', handleBeforeUnload)
  window.addEventListener('keydown', preventDefaultSaveBehavior)
})

onUnmounted(() => {
  window.removeEventListener('beforeunload', handleBeforeUnload)
  window.removeEventListener('keydown', preventDefaultSaveBehavior)
})
</script>

<template>
  <EditorPageQueryOverlay :query="initQuery" class="h-full w-full">
    <template #overlay-header>
      <NavbarWrapper />
    </template>
    <GameEditorPageLayout v-if="state != null" :state="state">
      <template #navbar>
        <EditorNavbar />
      </template>
      <GameEditor ref="gameEditor" />
    </GameEditorPageLayout>
  </EditorPageQueryOverlay>
</template>
