<template>
  <section class="min-h-full w-full flex flex-col bg-grey-300">
    <header class="flex-none">
      <EditorNavbar
        :project="state?.project ?? null"
        :state="state"
        @project-renamed="emit('projectRenamed', $event)"
      />
    </header>
    <main class="flex-[1_1_0] flex gap-xl p-4 pt-2">
      <UIDetailedLoading v-if="allQueryRet.isLoading.value" :percentage="allQueryRet.progress.value.percentage">
        <span>{{ $t(allQueryRet.progress.value.desc ?? { en: 'Loading...', zh: '加载中...' }) }}</span>
      </UIDetailedLoading>
      <UIError v-else-if="allQueryRet.error.value != null" :retry="allQueryRet.refetch">
        {{ $t(allQueryRet.error.value.userMessage) }}
      </UIError>
      <EditorContextProvider v-else :project="state!.project" :state="state!">
        <CodeEditorProvider :monaco="monacoQueryRet.data.value!">
          <ProjectEditor />
        </CodeEditorProvider>
      </EditorContextProvider>
    </main>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted } from 'vue'
import { useRouter } from 'vue-router'
import { useSignedIn } from '@/stores/user'
import { useRegisterLoading } from '@/utils/readiness'
import type { ProjectIdentifier } from '@/utils/project-route'
import { composeQuery, useQuery } from '@/utils/query'
import { UIDetailedLoading, UIError } from '@/components/ui'
import { useI18n } from '@/utils/i18n'
import { useNetwork } from '@/utils/network'
import { untilNotNull, usePageTitle } from '@/utils/utils'
import { useScopedRouterWithPathParam } from '@/utils/route'
import EditorNavbar from '@/components/editor/game/navbar/EditorNavbar.vue'
import EditorContextProvider from '@/components/editor/game/EditorContextProvider.vue'
import ProjectEditor from '@/components/editor/game/ProjectEditor.vue'
import { CodeEditorProvider, loadMonaco } from '@/components/editor/game/spx-code-editor'
import { usePublishProject } from '@/components/project/game'
import { useEditorNavigationGuard } from '../common/editor-navigation'
import { EditorState } from '@/components/editor/game/editor-state'
import { LocalProjectCache, useProjectRecovery } from '../common/project-recovery'
import { cloudHelpers } from '@/models/common/cloud'
import type { Metadata, ProjectSerialized } from '@/models/project'
import { GameProject } from '@/models/game/project'

const props = defineProps<{
  ownerNameInput: string
  projectNameInput: string
  inEditorPath: string | string[]
  cloudData: ProjectSerialized<Metadata>
  loadedPublished: boolean
}>()
const emit = defineEmits<{ projectRenamed: [project: ProjectIdentifier] }>()

const localCache = new LocalProjectCache('XBUILDER_CACHED_PROJECT')

const signedIn = useSignedIn()

const router = useRouter()
const routeProjectIdentifier = computed<ProjectIdentifier>(() => ({
  owner: props.ownerNameInput,
  name: props.projectNameInput
}))

const i18n = useI18n()
const { isOnline } = useNetwork()

const recovery = useProjectRecovery()

const inEditorRouter = useScopedRouterWithPathParam('inEditorPath', () => props.inEditorPath)

const stateQueryRet = useQuery({
  queryKey: () => [routeProjectIdentifier.value.owner, routeProjectIdentifier.value.name],
  queryFn: async (ctx) => {
    const project = new GameProject()
    project.disposeOnSignal(ctx.signal)
    ;(window as any).project = project // for debug purpose, TODO: remove me
    ctx.signal.throwIfAborted()
    const state = new EditorState(i18n, project, isOnline, signedIn, cloudHelpers, localCache)
    state.disposeOnSignal(ctx.signal)
    await state.editing.loadProject(props.cloudData, recovery, ctx.reporter, ctx.signal, props.loadedPublished)
    state.editing.startEditing()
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

const monacoQueryRet = useQuery({
  queryFn: async (ctx) => {
    ctx.reporter.startAutoReport(1000, { signal: ctx.signal })
    const monaco = await loadMonaco(i18n.lang.value)
    ctx.reporter.report(1)
    return monaco
  },
  failureSummaryMessage: {
    en: 'Failed to load code editor',
    zh: '加载代码编辑器失败'
  }
})

const allQueryRet = useQuery({
  queryFn: (ctx) =>
    Promise.all([
      composeQuery(ctx, stateQueryRet, [{ en: 'Loading project...', zh: '加载项目中...' }, 2]),
      composeQuery(ctx, monacoQueryRet, [{ en: 'Loading code editor...', zh: '加载代码编辑器中...' }, 1])
    ]),
  failureSummaryMessage: { en: 'Failed to load editor', zh: '加载编辑器失败' }
})

// TODO: Evaluate dropping the error check: it currently keeps consumers waiting until editor context is available.
useRegisterLoading(() => allQueryRet.isLoading.value || allQueryRet.error.value != null)

const publishProject = usePublishProject()

onMounted(async () => {
  // `?publish`
  const currentRoute = router.currentRoute.value
  const { publish, ...restQuery } = currentRoute.query
  const shouldPublish = publish !== undefined // Vue Router returns `publish: null` for `?publish`
  if (shouldPublish) {
    const s = await untilNotNull(state)
    publishProject(s.project, s.editing).finally(() => {
      router.replace({ query: restQuery }) // Remove `publish` from query
    })
  }
})

useEditorNavigationGuard(() => state.value?.editing ?? null)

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
