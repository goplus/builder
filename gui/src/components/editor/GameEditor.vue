<template>
  <section class="min-h-full w-full flex flex-col bg-grey-300">
    <header class="flex-none">
      <EditorNavbar :project="state?.project ?? null" :state="state" />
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

<script lang="ts">
const LOCAL_CACHE_KEY = 'XBUILDER_CACHED_PROJECT'

class LocalCache implements ILocalCache {
  constructor(private helpers: LocalHelpers) {}
  load(signal?: AbortSignal) {
    return this.helpers.load(LOCAL_CACHE_KEY, signal)
  }
  save(serialized: ProjectSerialized, signal?: AbortSignal): Promise<void> {
    return this.helpers.save(LOCAL_CACHE_KEY, serialized, signal)
  }
  clear() {
    return this.helpers.clear(LOCAL_CACHE_KEY)
  }
}
</script>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, watch } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRouter } from 'vue-router'
import { useSignedIn } from '@/stores/user'
import { useGuidedTutorial } from '@/components/tutorials/guided/guided-tutorial'
import { getProjectEditorRoute } from '@/apps/xbuilder/router'
import { useRegisterLoading } from '@/utils/readiness'
import {
  getProjectEditorRouteParams,
  isSameProjectIdentifier,
  toProjectIdentifier,
  type ProjectIdentifier
} from '@/utils/project-route'
import { composeQuery, useQuery } from '@/utils/query'
import { UIDetailedLoading, UIError, useConfirmDialogWithResult, useMessage } from '@/components/ui'
import { type LocaleMessage, useI18n } from '@/utils/i18n'
import { useNetwork } from '@/utils/network'
import { untilNotNull, usePageTitle } from '@/utils/utils'
import { Exception } from '@/utils/exception'
import { useScopedRouterWithPathParam } from '@/utils/route'
import EditorNavbar from '@/components/editor/navbar/EditorNavbar.vue'
import EditorContextProvider from '@/components/editor/EditorContextProvider.vue'
import ProjectEditor from '@/components/editor/ProjectEditor.vue'
import { CodeEditorProvider, loadMonaco } from '@/components/editor/spx-code-editor'
import { usePublishProject } from '@/components/project'
import { EditingMode, type ILocalCache } from '@/components/editor/editing'
import { EditorState } from '@/components/editor/editor-state'
import { cloudHelpers } from '@/models/common/cloud'
import { localHelpers, type LocalHelpers } from '@/models/common/local'
import type { Metadata, ProjectSerialized } from '@/models/project'
import { SpxProject } from '@/models/spx/project'

const props = defineProps<{
  ownerNameInput: string
  projectNameInput: string
  inEditorPath: string | string[]
  cloudData: ProjectSerialized<Metadata>
  loadedPublished: boolean
}>()
const localCache = new LocalCache(localHelpers)

const signedIn = useSignedIn()
const guidedTutorial = useGuidedTutorial()
// A sample opened in a preview stays a practice copy for this editor's lifetime.
const isGuidedPreview = guidedTutorial.previewTitle != null

const router = useRouter()
const routeProjectIdentifier = computed<ProjectIdentifier>(() => ({
  owner: props.ownerNameInput,
  name: props.projectNameInput
}))

const confirm = useConfirmDialogWithResult()
const i18n = useI18n()
const { t } = i18n
const { isOnline } = useNetwork()
const m = useMessage()

const confirmOpenTargetWithAnotherInCache = (targetName: string, cachedName: string): Promise<boolean> => {
  return confirm({
    title: t({
      en: `Open project ${targetName}?`,
      zh: `打开项目 ${targetName}？`
    }),
    content: t({
      en: `There are unsaved changes for project ${cachedName}. The changes will be discarded if you continue to open project ${targetName}. Are you sure to continue?`,
      zh: `项目 ${cachedName} 存在未保存的变更，若继续打开项目 ${targetName}，项目 ${cachedName} 的变更将被丢弃。确定继续吗？`
    }),
    cancelText: t({
      en: `Open project ${cachedName}`,
      zh: `打开项目 ${cachedName}`
    })
  })
}

function confirmDiscardStaleCache() {
  return confirm({
    title: t({ en: 'Open the cloud version?', zh: '打开云端版本？' }),
    content: t({
      en: 'The local draft differs from the cloud version and cannot be saved to the cloud or published. Opening the cloud version discards the draft.',
      zh: '本地草稿与云端版本不一致，无法保存到云端或发布。打开云端版本会丢弃本地草稿。'
    }),
    cancelText: t({ en: 'Open local draft', zh: '打开本地草稿' }),
    confirmText: t({ en: 'Open cloud version', zh: '打开云端版本' })
  })
}

const inEditorRouter = useScopedRouterWithPathParam('inEditorPath', () => props.inEditorPath)

const stateQueryRet = useQuery({
  queryKey: () => [
    routeProjectIdentifier.value.owner,
    routeProjectIdentifier.value.name,
    isGuidedPreview ? guidedTutorial.previewSessionKey : null
  ],
  queryFn: async (ctx) => {
    const project = new SpxProject()
    project.disposeOnSignal(ctx.signal)
    ;(window as any).project = project // for debug purpose, TODO: remove me
    ctx.signal.throwIfAborted()
    const state = new EditorState(i18n, project, isOnline, signedIn, cloudHelpers, localCache)
    state.disposeOnSignal(ctx.signal)
    if (isGuidedPreview) {
      const { metadata, files } = props.cloudData
      await project.load({ metadata: { displayName: metadata.displayName }, files })
      ctx.signal.throwIfAborted()
    } else {
      await state.editing.loadProject(
        props.cloudData,
        {
          confirmOpenTargetWithAnotherInCache,
          confirmDiscardStaleCache,
          openProject
        },
        ctx.reporter,
        ctx.signal,
        props.loadedPublished
      )
    }
    state.editing.startEditing()
    state.syncWithRouter(inEditorRouter)
    return state
  },
  failureSummaryMessage: { en: 'Failed to load project', zh: '加载项目失败' }
})

const state = stateQueryRet.data
const currentProjectIdentifier = computed(() =>
  toProjectIdentifier(state.value?.project.owner, state.value?.project.name)
)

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

watch(currentProjectIdentifier, (nextProjectIdentifier) => {
  if (nextProjectIdentifier == null || isSameProjectIdentifier(nextProjectIdentifier, routeProjectIdentifier.value)) {
    return
  }
  const currentRoute = router.currentRoute.value
  router.replace({
    params: getProjectEditorRouteParams(currentRoute.params, nextProjectIdentifier),
    query: currentRoute.query,
    hash: currentRoute.hash
  })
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
  if (shouldPublish && !isGuidedPreview) {
    const s = await untilNotNull(state)
    publishProject(s.project, s.editing).finally(() => {
      router.replace({ query: restQuery }) // Remove `publish` from query
    })
  }
})

async function checkBeforeLeavingProject() {
  const es = state.value
  if (es == null) return true
  const okToLeave = await checkChangesNotToBeSaved(es)
  if (!okToLeave) return false
  return ensureAutoSaved(es)
}

onBeforeRouteLeave(checkBeforeLeavingProject)
onBeforeRouteUpdate((to, from) => {
  const { ownerNameInput, projectNameInput } = to.params
  if (ownerNameInput === from.params.ownerNameInput && projectNameInput === from.params.projectNameInput) return true
  return checkBeforeLeavingProject()
})

/**
 * Check changes that will not be saved, then confirm with user.
 * If it is OK to leave, return true, otherwise return false.
 */
async function checkChangesNotToBeSaved(es: EditorState) {
  const hasEdits = es.editing.mode === EditingMode.EffectFree && es.editing.dirty
  if (!hasEdits) return true
  return confirmLeaveEditor({
    en: `Project edits will not be saved if you leave now. Are you sure to leave?`,
    zh: `若现在离开，对项目的修改将不会被保存。确定要离开吗？`
  })
}

function confirmLeaveEditor(content: LocaleMessage): Promise<boolean> {
  return confirm({
    title: t({
      en: 'Leave editor',
      zh: '离开编辑器'
    }),
    content: t(content),
    cancelText: t({
      en: 'Keep editing',
      zh: '继续编辑'
    }),
    confirmText: t({
      en: 'Leave',
      zh: '离开'
    })
  })
}

/**
 * Ensure the changes are auto-saved to cloud.
 * Return whether the navigation should proceed.
 */
function ensureAutoSaved(es: EditorState) {
  const editing = es.editing
  if (!editing.dirty || editing.mode !== EditingMode.AutoSave || editing.saving == null) return true
  return m
    .withLoading(
      editing.flushSaving(),
      t({
        en: 'Saving project...',
        zh: '保存项目中...'
      })
    )
    .then(
      () => true,
      (e) => {
        const errorMessage =
          e instanceof Exception && e.userMessage != null
            ? { en: `: ${e.userMessage.en}`, zh: `：${e.userMessage.zh}` }
            : { en: '', zh: '' }
        return confirmLeaveEditor({
          en: `Project edits failed to save${errorMessage.en}. Your latest changes have not been uploaded and may be lost if browser data is cleared. Are you sure to leave?`,
          zh: `项目修改保存失败${errorMessage.zh}。最新修改尚未上传，清除浏览器数据后可能丢失。确定要离开吗？`
        })
      }
    )
}

function handleBeforeUnload(event: BeforeUnloadEvent) {
  const es = state.value
  if (es == null) return
  if (es.editing.dirty) event.preventDefault()
}

function preventDefaultSaveBehavior(event: KeyboardEvent) {
  const { metaKey, ctrlKey, key } = event
  // command/ctrl + s
  if ((metaKey || ctrlKey) && key.toLowerCase() === 's') {
    event.preventDefault()
  }
}

onMounted(() => {
  window.addEventListener('beforeunload', handleBeforeUnload)
  window.addEventListener('keydown', preventDefaultSaveBehavior)
})

onUnmounted(() => {
  window.removeEventListener('beforeunload', handleBeforeUnload)
  window.removeEventListener('keydown', preventDefaultSaveBehavior)
})

function openProject(owner: string, name: string) {
  router.push(getProjectEditorRoute(owner, name))
}
</script>
