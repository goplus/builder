<script setup lang="ts">
/**
 * Editor for one Playground Lesson: the lesson's views, switched from an activity bar, with the embedded project's
 * editor kept mounted throughout, plus the learner preview.
 */
import { isEqual } from 'lodash'
import { computed, nextTick, onUnmounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ActionException, capture, useMessageHandle } from '@/utils/exception'
import { composeQuery, createResolvedQueryRet, QueryMode, useQueryV2 } from '@/utils/query'
import {
  makeChildScopedRouter,
  path2PathSegments,
  useRouteQueryParamStr,
  useScopedRouterWithPathParam
} from '@/utils/route'
import { usePageTitle } from '@/utils/utils'
import { parseProjectFullName, stringifyProjectFullName } from '@/apis/project'
import { cloudStorage, type CloudProject } from '@/models/common/cloud/storage'
import { PlaygroundLessonProject } from '@/models/playground-lesson/project'
import { useCourse } from '@/stores/course'
import { useSignedIn } from '@/stores/user'
import { UIButton, UICard, UIDetailedLoading, UIError, UILoading, useModal } from '@/components/ui'
import { useCopilot } from '@/components/copilot/context'
import type { SessionExported } from '@/components/copilot/copilot'
import { History } from '@/components/editor/common/history'
import EditorHistoryButtons from '@/components/editor/common/navbar/EditorHistoryButtons.vue'
import EditorModeSwitch from '@/components/editor/common/navbar/EditorModeSwitch.vue'
import LessonPlayground from '@/components/tutorials/playground/LessonPlayground.vue'
import LessonPlaygroundCompletionModal from '@/components/tutorials/playground/LessonPlaygroundCompletionModal.vue'
import type { PlaygroundLessonCompletion } from '@/components/tutorials/playground/program'
import { getCourseManagementRoute, getCoursePageRoute } from '@/apps/xbuilder/router'
import LessonProjectActivityBar from './LessonProjectActivityBar.vue'
import { startVideoDimensionsUpdate } from './video-dimensions'
import LessonProjectConfigDoc from './LessonProjectConfigDoc.vue'
import LessonProjectResourceGrid from './LessonProjectResourceGrid.vue'
import LessonProjectProgramDoc from './LessonProjectProgramDoc.vue'
import { useLessonCodeEditor } from './code-editor'
import { useLessonEditorCopilot } from './copilot'
import { getProjectEditorHost, type ProjectEditorHost } from './project'
import { getViewPath, resolveView, type LessonView } from './lesson-views'
import LessonEditorPageLayout from '../common/lesson/LessonEditorPageLayout.vue'
import LessonProjectEditorNavbar from '../common/lesson/LessonProjectEditorNavbar.vue'
import { createEditorFlush } from '../common/flush'
import { useEditorPageNavigationGuard } from '../common/editor-page-navigation'
import { useCreateEditing } from '../common/editing'
import { useInvalidateCourseLessons } from '../common/lesson/lesson-editing'

defineOptions({ inheritAttrs: false })
const props = defineProps<{
  cloudProject: CloudProject
  inEditorPath: string | string[]
}>()
const previewPathPrefix = 'preview'
const router = useScopedRouterWithPathParam('inEditorPath', () => props.inEditorPath)

const signedIn = useSignedIn()
const createEditing = useCreateEditing()
const projectQuery = useQueryV2({
  queryKey: () => [props.cloudProject.projectData.id],
  queryFn: async (ctx) => {
    const { signal } = ctx
    signal.throwIfAborted()
    const project = new PlaygroundLessonProject()
    project.disposeOnSignal(signal)
    project.project.setKey('playground-lesson:' + props.cloudProject.projectData.id)
    const { cloudProject } = props
    const editing = createEditing(project, cloudProject)
    const history = new History(project, editing.mutex)
    editing.disposeOnSignal(signal)
    await editing.loadProject(ctx)
    editing.startEditing()
    const waitForDimensions = startVideoDimensionsUpdate(project, signal)
    // Record edits to the lesson and its embedded project in one history.
    return {
      project,
      editing,
      history,
      cloudProject,
      ...createEditorFlush(editing, async () => {
        await Promise.all([activeEditorState.value?.thumbnailUpdater.flush(), waitForDimensions()])
      })
    }
  },
  failureSummaryMessage: { en: 'Failed to load project', zh: '加载项目失败' }
})
useEditorPageNavigationGuard(() => projectQuery.data.value ?? null)
useInvalidateCourseLessons(() => projectQuery.data.value?.cloudProject ?? null)
const courseID = useRouteQueryParamStr('course', '')
const courseQuery = useCourse(() => courseID.value || null, { mode: QueryMode.Snapshot })
const stateQueryRet = useQueryV2({
  queryFn: async (ctx) => {
    const [projectState, course] = await Promise.all([composeQuery(ctx, projectQuery), composeQuery(ctx, courseQuery)])
    return { ...projectState, course }
  }
})
defineExpose({ initQuery: stateQueryRet })
const state = stateQueryRet.data
const course = computed(() => state.value?.course)
const route = useRoute()

const openCompletion = useModal(LessonPlaygroundCompletionModal)
const copilot = useCopilot()

const codeEditorQuery = useLessonCodeEditor(state)

const isPreviewRoute = computed(() => router.currentPath.value[0] === previewPathPrefix)
usePageTitle(() => {
  const title = projectQuery.data.value?.project.metadata.displayName ?? props.cloudProject.projectData.displayName
  const page = isPreviewRoute.value
    ? { en: 'Lesson preview', zh: '预览这节课' }
    : { en: 'Lesson editor', zh: '编辑这节课' }
  return [{ en: title, zh: title }, page]
})
const resolved = computed(() => resolveView(router.currentPath.value))
const open = computed(() => resolved.value.open)
const inProjectEditorRouter = makeChildScopedRouter(router, ['project'])
const inPreviewRouter = makeChildScopedRouter(router, [previewPathPrefix])
const projectEditorHost = useTemplateRef<ProjectEditorHost>('projectEditorHost')
const activeEditorState = computed(() =>
  !isPreviewRoute.value && open.value.view === 'project' ? projectEditorHost.value?.initQuery.data.value ?? null : null
)
let returnPath: string[] = []
watch(
  () => projectQuery.data.value?.cloudProject?.projectData.id,
  () => {
    returnPath = []
  }
)

const { fn: openPreview, isLoading: isOpeningPreview } = useMessageHandle(
  async () => {
    returnPath = router.currentPath.value
    await router.push([previewPathPrefix])
  },
  { en: 'Failed to open lesson preview', zh: '打开预览失败' }
)

function exitPreview() {
  return router.push(returnPath)
}

// Silent while previewing: there the Copilot belongs to the learner's session and must see what a learner's would.
useLessonEditorCopilot(
  () => props.cloudProject.projectData.id,
  () => state.value!.project,
  open,
  () => state.value != null && !isPreviewRoute.value
)

function openView(view: LessonView) {
  return router.push(getViewPath(view))
}

// Keep the URL saying what is on screen: a path inside a view (a single video, as earlier versions addressed one) or
// one no view edits is replaced by the path of the view that shows it. Not on the preview route, whose path belongs
// to the playground.
watch(
  () =>
    state.value == null || isPreviewRoute.value || isEqual(resolved.value.path, router.currentPath.value)
      ? null
      : resolved.value.path,
  (target) => {
    if (target != null) void router.push(target, { replace: true })
  },
  { immediate: true }
)

// Preview runs the real Tutorial lifecycle on a snapshot of the author's current work, so learner-side
// edits and lesson execution never touch the working copy. The playground drives its scoped editor path;
// entering and leaving preview, also through browser history, drives the state below.
const preview = shallowRef<PlaygroundLessonProject | null>(null)
const previewProjectQueryRet = createResolvedQueryRet(preview)
// The editor owns every snapshot it hands the playground, which runs it but does not dispose it: one taken off
// the screen is disposed once the playground has unmounted, and the one on screen when the editor goes, in
// `onUnmounted`.
watch(preview, (_, previous) => {
  if (previous != null) void nextTick(() => previous.dispose())
})
/** Why the preview could not start; errors while it runs are shown by the playground. */
const previewError = shallowRef<ActionException | null>(null)

// Only the lesson being edited has a working copy; its neighbors are loaded from their saved projects.
const workingLessonName = computed(() => {
  const { owner, name } = state.value?.cloudProject?.projectData ?? {}
  return owner == null || name == null ? null : stringifyProjectFullName(owner, name)
})
const previewLessonName = ref<string | null>(null)
const position = computed(() =>
  previewLessonName.value == null ? -1 : course.value?.lessons.indexOf(previewLessonName.value) ?? -1
)
const previous = computed(() => (position.value > 0 ? course.value?.lessons[position.value - 1] : null))
const next = computed(() => (position.value >= 0 ? course.value?.lessons[position.value + 1] : null))
let previewController: AbortController | null = null

async function startPreviewedLesson(lessonName: string | null, fromStart = true) {
  const current = state.value
  if (current == null) return
  previewController?.abort()
  previewController = new AbortController()
  const { signal } = previewController
  previewLessonName.value = lessonName
  previewError.value = null
  preview.value = null
  const snapshot = new PlaygroundLessonProject()
  try {
    const selected =
      lessonName == null || lessonName === workingLessonName.value ? null : parseProjectFullName(lessonName)
    const cloudProject =
      selected == null ? current.cloudProject : await cloudStorage.open(selected.owner, selected.project, signal)
    const source =
      selected == null
        ? await current.editing.mutex.runExclusive(() => current.project.export())
        : await cloudProject.getProject({ preferPublished: cloudProject.projectData.owner !== signedIn.username })
    snapshot.project.setKey('playground-lesson:' + cloudProject.projectData.id)
    await snapshot.load(source, signal)
    signal.throwIfAborted()
    if (fromStart || inPreviewRouter.currentPath.value.length === 0) {
      await inPreviewRouter.push(path2PathSegments(snapshot.config.inEditorPath), { replace: true })
    }
    signal.throwIfAborted()
    preview.value = snapshot
  } catch (error) {
    snapshot.dispose()
    if (signal.aborted) return
    capture(error, 'Failed to load lesson preview')
    previewError.value = new ActionException(error, { en: 'Failed to load lesson preview', zh: '加载预览失败' })
  }
}

function restartPreview() {
  return startPreviewedLesson(previewLessonName.value)
}

/**
 * The author's copilot session and panel state, stashed while a preview runs: the playground's runner takes the
 * copilot over with the learner's session (`startSession` ends whatever is current).
 */
let authorCopilot: { session: SessionExported | null; active: boolean } | null = null

function stashAuthorCopilot() {
  if (authorCopilot != null) return
  authorCopilot = { session: copilot.exportCurrentSession(), active: copilot.active }
}

/** Restore the author after the preview UI has unmounted. */
function restoreAuthorCopilot() {
  const stashed = authorCopilot
  if (stashed == null) return
  authorCopilot = null
  if (stashed.session != null) copilot.restoreSession(stashed.session)
  else copilot.endCurrentSession()
  if (stashed.active) copilot.open()
  else copilot.close()
}

// `immediate` covers landing directly on the preview URL.
watch(
  [state, isPreviewRoute],
  ([current, isPreview]) => {
    if (current == null || !isPreview) {
      previewController?.abort()
      preview.value = null
      // Restore the panel after DockedCopilotUI's onUnmounted has re-enabled the global UI.
      void nextTick(() => {
        // The route can change again before RouterView passes the new path to this editor.
        const path = route.params.inEditorPath
        const firstSegment = Array.isArray(path) ? path[0] : path
        if (state.value == null || firstSegment !== previewPathPrefix) restoreAuthorCopilot()
      })
      return
    }
    stashAuthorCopilot()
    void startPreviewedLesson(workingLessonName.value, false)
  },
  { immediate: true }
)

const { fn: handlePreviewCompleted } = useMessageHandle(
  async (completion: PlaygroundLessonCompletion) => {
    const lesson = preview.value
    if (lesson == null) return
    const nextLesson = next.value
    const action = await openCompletion(
      {
        lesson,
        hasNextLesson: nextLesson != null,
        feedback: completion.feedback,
        exitLabel: { en: 'Back to editor', zh: '返回编辑器' }
      },
      { signal: lesson.getSignal() }
    )
    // Browser history can replace the preview while the completion modal is open.
    if (preview.value !== lesson || lesson.isDisposed) return
    if (action === 'retry') return restartPreview()
    if (action === 'next' && nextLesson != null) return startPreviewedLesson(nextLesson)
    if (action === 'exit') exitPreview()
  },
  { en: 'Failed to finish the preview', zh: '结束预览失败' }
)

onUnmounted(() => {
  previewController?.abort()
  preview.value?.dispose()
  restoreAuthorCopilot()
})
</script>

<template>
  <LessonEditorPageLayout v-if="state != null" :state="state">
    <LessonProjectEditorNavbar v-if="!isPreviewRoute">
      <template #history>
        <EditorHistoryButtons v-if="!activeEditorState?.codeReadOnly" />
      </template>
      <template #actions>
        <EditorModeSwitch v-if="activeEditorState != null" :state="activeEditorState" />
        <UIButton
          v-radar="{ name: 'preview-button', desc: 'Preview the current draft as a learner' }"
          class="mr-3"
          size="small"
          type="secondary"
          :loading="isOpeningPreview"
          @click="openPreview"
          >{{ $t({ en: 'Preview', zh: '预览' }) }}</UIButton
        >
      </template>
    </LessonProjectEditorNavbar>
    <div
      v-radar="{
        name: 'lesson-editor',
        desc: 'Editor for a Playground Lesson: its views, the open one and the preview'
      }"
      class="relative min-h-0 w-full flex flex-1 flex-col bg-grey-300"
    >
      <header
        v-if="isPreviewRoute"
        v-radar="{
          name: 'preview-banner',
          desc: 'Shows that the lesson is being previewed, with a button to go back to the editor'
        }"
        class="flex items-center gap-3 bg-primary-100 px-4 py-1 text-sm"
      >
        <span class="flex-1 truncate"
          >{{ $t({ en: 'Lesson preview', zh: '预览这节课' }) }} · {{ preview?.metadata.displayName }}</span
        >
        <template v-if="course != null">
          <RouterLink
            :to="
              course.owner === signedIn.username ? getCourseManagementRoute(course.id) : getCoursePageRoute(course.id)
            "
            >{{ course.title }}</RouterLink
          >
          <UIButton v-if="previous != null" type="secondary" size="small" @click="startPreviewedLesson(previous)">{{
            $t({ en: 'Previous lesson', zh: '上一课' })
          }}</UIButton>
          <UIButton v-if="next != null" type="secondary" size="small" @click="startPreviewedLesson(next)">{{
            $t({ en: 'Next lesson', zh: '下一课' })
          }}</UIButton>
        </template>
        <UIButton
          v-radar="{ name: 'back-to-editor-button', desc: 'Stop previewing and return to the lesson editor' }"
          type="secondary"
          size="small"
          @click="exitPreview"
        >
          {{ $t({ en: 'Back to editor', zh: '返回编辑器' }) }}
        </UIButton>
      </header>
      <!-- No left padding when editing, so the activity bar meets the window's edge. -->
      <div
        :role="isPreviewRoute ? undefined : 'main'"
        class="flex min-w-0 flex-[1_1_0]"
        :class="isPreviewRoute ? 'flex-col' : 'gap-xl p-4 pt-2 pl-0'"
      >
        <LessonProjectActivityBar v-if="!isPreviewRoute" :open="open.view" @select="openView" />
        <template v-if="isPreviewRoute">
          <UIError v-if="previewError != null" class="flex-1" :retry="restartPreview">
            {{ $t(previewError.userMessage) }}
          </UIError>
          <LessonPlayground
            v-else-if="preview != null"
            class="flex-1"
            :project-query-ret="previewProjectQueryRet"
            :router="inPreviewRouter"
            @lesson-completed="handlePreviewCompleted"
            @lesson-restart="restartPreview"
          />
          <UIDetailedLoading v-else class="flex-1" :percentage="0">
            <span>{{ $t({ en: 'Preparing preview...', zh: '准备预览中...' }) }}</span>
          </UIDetailedLoading>
        </template>
        <UICard v-else-if="open.view !== 'project'" class="min-w-0 flex-[1_1_0] flex flex-col overflow-hidden">
          <LessonProjectConfigDoc
            v-if="open.view === 'lesson'"
            :project="state.project"
            :history="state.history"
            :mutex="state.editing.mutex"
          />
          <!-- Keyed so each page starts fresh. -->
          <LessonProjectResourceGrid
            v-else-if="open.view === 'videos' || open.view === 'images'"
            :key="open.view"
            :project="state.project"
            :view="open.view"
            :history="state.history"
          />
          <template v-else>
            <UILoading v-if="codeEditorQuery.isLoading.value" />
            <UIError v-else-if="codeEditorQuery.error.value != null" :retry="codeEditorQuery.refetch">
              {{ $t(codeEditorQuery.error.value.userMessage) }}
            </UIError>
            <LessonProjectProgramDoc v-else-if="codeEditorQuery.data.value != null" />
          </template>
        </UICard>
        <!-- Always mounted, so the author's editor state outlives view switches and the preview; the host renders the
             Project Editor UI only while `active`. -->
        <component
          :is="getProjectEditorHost(state.project.config.project.type)"
          ref="projectEditorHost"
          :project="state.project.project"
          :router="inProjectEditorRouter"
          :editing="state.editing"
          :history="state.history"
          :active="!isPreviewRoute && open.view === 'project'"
        />
      </div>
    </div>
  </LessonEditorPageLayout>
</template>
