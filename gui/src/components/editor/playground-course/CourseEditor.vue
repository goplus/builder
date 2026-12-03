<script setup lang="ts">
/**
 * Editor for one Playground Course: the course's views, switched from an activity bar, with the embedded project's
 * editor kept mounted throughout, plus the learner preview.
 */
import { isEqual } from 'lodash'
import { computed, nextTick, onUnmounted, ref, shallowRef, watch } from 'vue'
import { ActionException, capture, useMessageHandle } from '@/utils/exception'
import { createResolvedQueryRet } from '@/utils/query'
import { makeChildScopedRouter, path2PathSegments, type IScopedRouter } from '@/utils/route'
import { useSignedIn } from '@/stores/user'
import type { CourseSeries } from '@/apis/course-series'
import { parseProjectFullName, stringifyProjectFullName } from '@/apis/project'
import { getCourseManagementRoute, getCourseSeriesPageRoute } from '@/apps/xbuilder/router'
import { cloudHelpers } from '@/models/common/cloud'
import { PlaygroundCourseProject } from '@/models/playground-course/project'
import { useCopilot } from '@/components/copilot/context'
import type { SessionExported } from '@/components/copilot/copilot'
import type { EditorState } from '@/components/editor/game/editor-state'
import { History } from '@/components/editor/common/history'
import CoursePlayground from '@/components/tutorials/playground/CoursePlayground.vue'
import CoursePlaygroundCompletionModal from '@/components/tutorials/playground/CoursePlaygroundCompletionModal.vue'
import type { PlaygroundCourseCompletion } from '@/components/tutorials/playground/program'
import { UIButton, UICard, UIDetailedLoading, UIError, UILoading, useModal } from '@/components/ui'
import CourseActivityBar from './CourseActivityBar.vue'
import CourseConfigDoc from './CourseConfigDoc.vue'
import CourseResourceGrid from './CourseResourceGrid.vue'
import CourseTextDoc from './CourseTextDoc.vue'
import { useCourseCodeEditor } from './code-editor'
import { useCourseEditorCopilot } from './copilot'
import { getProjectEditorHost } from './project'
import { getViewPath, resolveView, type CourseView } from './course-views'

const props = defineProps<{
  series?: CourseSeries | null
  /** The author's working copy, already loaded. Its owner disposes it, not the editor. */
  project: PlaygroundCourseProject
  /** Navigation scoped to this Course Editor. */
  router: IScopedRouter
}>()

const signedIn = useSignedIn()
const emit = defineEmits<{ exitPreview: [] }>()
const openCompletion = useModal(CoursePlaygroundCompletionModal)
const copilot = useCopilot()
const projectEditorHost = computed(() => getProjectEditorHost(props.project.config.project.type))

/** Reported by the project editor host; null until the host has initialized it. */
const editorState = shallowRef<EditorState | null>(null)

// One history for the whole course, the embedded project included, which the project's editor records into too.
const history = new History(props.project)
const codeEditorQuery = useCourseCodeEditor(() => props.project, history)

const previewPathPrefix = 'preview'
const isPreviewRoute = computed(() => props.router.currentPath.value[0] === previewPathPrefix)
const resolved = computed(() => resolveView(props.router.currentPath.value))
const open = computed(() => resolved.value.open)
const inProjectEditorRouter = makeChildScopedRouter(props.router, ['project'])
const inPreviewRouter = makeChildScopedRouter(props.router, [previewPathPrefix])
const activeEditorState = computed(() =>
  !isPreviewRoute.value && open.value.view === 'project' ? editorState.value : null
)
defineExpose({ history, activeEditorState })

// Silent while previewing: there the Copilot belongs to the learner's session and must see what a learner's would.
useCourseEditorCopilot(
  () => props.project,
  () => open.value,
  () => isPreviewRoute.value
)

function openView(view: CourseView) {
  return props.router.push(getViewPath(view))
}

// Keep the URL saying what is on screen: a path inside a view (a single video, as earlier versions addressed one) or
// one no view edits is replaced by the path of the view that shows it. Not on the preview route, whose path belongs
// to the playground.
watch(
  () =>
    isPreviewRoute.value || isEqual(resolved.value.path, props.router.currentPath.value) ? null : resolved.value.path,
  (target) => {
    if (target != null) void props.router.push(target, { replace: true })
  },
  { immediate: true }
)

// Preview runs the real Tutorial lifecycle on a snapshot of the author's current work, so learner-side
// edits and course execution never touch the working copy. The playground drives its scoped editor path;
// entering and leaving preview, also through browser history, drives the state below.
const preview = shallowRef<PlaygroundCourseProject | null>(null)
const previewProjectQueryRet = createResolvedQueryRet(preview)
// The editor owns every snapshot it hands the playground, which runs it but does not dispose it: one taken off
// the screen is disposed once the playground has unmounted, and the one on screen when the editor goes, in
// `onUnmounted`.
watch(preview, (_, previous) => {
  if (previous != null) void nextTick(() => previous.dispose())
})
/** Why the preview could not start; errors while it runs are shown by the playground. */
const previewError = shallowRef<ActionException | null>(null)

// Only the course being edited has a working copy; its neighbors are loaded from their saved projects.
const workingCourseName = computed(() => {
  const { owner, name } = props.project.metadata
  return owner == null || name == null ? null : stringifyProjectFullName(owner, name)
})
const previewCourseName = ref(workingCourseName.value)
const position = computed(() =>
  previewCourseName.value == null ? -1 : props.series?.courses.indexOf(previewCourseName.value) ?? -1
)
const previous = computed(() => (position.value > 0 ? props.series?.courses[position.value - 1] : null))
const next = computed(() => (position.value >= 0 ? props.series?.courses[position.value + 1] : null))
let previewController: AbortController | null = null

async function startPreviewedCourse(courseName: string | null, fromStart = true) {
  previewController?.abort()
  previewController = new AbortController()
  const { signal } = previewController
  previewCourseName.value = courseName
  previewError.value = null
  preview.value = null
  const snapshot = new PlaygroundCourseProject()
  try {
    const selected =
      courseName == null || courseName === workingCourseName.value ? null : parseProjectFullName(courseName)
    const serialized =
      selected == null
        ? await props.project.export(signal)
        : await cloudHelpers.load(
            selected.owner,
            selected.project,
            (project) => project.owner !== signedIn.username,
            signal
          )
    await snapshot.load(serialized, signal)
    signal.throwIfAborted()
    if (fromStart || inPreviewRouter.currentPath.value.length === 0) {
      await inPreviewRouter.push(path2PathSegments(snapshot.config.inEditorPath), { replace: true })
    }
    signal.throwIfAborted()
    preview.value = snapshot
  } catch (error) {
    snapshot.dispose()
    if (signal.aborted) return
    capture(error, 'Failed to load course preview')
    previewError.value = new ActionException(error, { en: 'Failed to load course preview', zh: '加载课程预览失败' })
  }
}

function restartPreview() {
  return startPreviewedCourse(previewCourseName.value)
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
  isPreviewRoute,
  (isPreview) => {
    if (!isPreview) {
      previewController?.abort()
      preview.value = null
      // Restore the panel after DockedCopilotUI's onUnmounted has re-enabled the global UI.
      void nextTick(() => {
        if (!isPreviewRoute.value) restoreAuthorCopilot()
      })
      return
    }
    stashAuthorCopilot()
    void startPreviewedCourse(workingCourseName.value, false)
  },
  { immediate: true }
)

const { fn: handlePreviewCompleted } = useMessageHandle(
  async (completion: PlaygroundCourseCompletion) => {
    const course = preview.value
    if (course == null) return
    const { owner, displayName, name } = course.metadata
    if (owner == null || name == null) return
    const action = await openCompletion(
      {
        course: { owner, name, title: displayName || name },
        series: props.series,
        preview: true,
        feedback: completion.feedback
      },
      { signal: course.getSignal() }
    )
    if (preview.value !== course || course.isDisposed) return
    if (action === 'retry') return restartPreview()
    if (action === 'next' && next.value != null) return startPreviewedCourse(next.value)
    if (action === 'exit') emit('exitPreview')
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
  <section
    v-radar="{
      name: 'course-editor',
      desc: 'Editor for a Playground Course: its views, the open one and the preview'
    }"
    class="relative min-h-0 w-full flex flex-1 flex-col bg-grey-300"
  >
    <header
      v-if="isPreviewRoute"
      v-radar="{
        name: 'preview-banner',
        desc: 'Shows that the course is being previewed, with a button to go back to the editor'
      }"
      class="flex items-center gap-3 bg-primary-100 px-4 py-1 text-sm"
    >
      <span class="flex-1 truncate"
        >{{ $t({ en: 'Course preview', zh: '课程预览' }) }} · {{ preview?.metadata.displayName || preview?.name }}</span
      >
      <template v-if="series != null">
        <RouterLink
          :to="
            series.owner === signedIn.username
              ? getCourseManagementRoute(series.id)
              : getCourseSeriesPageRoute(series.id)
          "
          >{{ series.title }}</RouterLink
        >
        <UIButton v-if="previous != null" type="secondary" size="small" @click="startPreviewedCourse(previous)">{{
          $t({ en: 'Previous course', zh: '上一课' })
        }}</UIButton>
        <UIButton v-if="next != null" type="secondary" size="small" @click="startPreviewedCourse(next)">{{
          $t({ en: 'Next course', zh: '下一课' })
        }}</UIButton>
      </template>
      <UIButton
        v-radar="{ name: 'back-to-editor-button', desc: 'Stop previewing and return to the course editor' }"
        type="secondary"
        size="small"
        @click="emit('exitPreview')"
      >
        {{ $t({ en: 'Back to editor', zh: '返回编辑器' }) }}
      </UIButton>
    </header>
    <!-- No left padding when editing, so the activity bar meets the window's edge. -->
    <main class="flex-[1_1_0] flex" :class="isPreviewRoute ? 'flex-col' : 'gap-xl p-4 pt-2 pl-0'">
      <CourseActivityBar v-if="!isPreviewRoute" :open="open.view" @select="openView" />
      <template v-if="isPreviewRoute">
        <UIError v-if="previewError != null" class="flex-1" :retry="restartPreview">
          {{ $t(previewError.userMessage) }}
        </UIError>
        <CoursePlayground
          v-else-if="preview != null"
          class="flex-1"
          :project-query-ret="previewProjectQueryRet"
          :router="inPreviewRouter"
          @course-completed="handlePreviewCompleted"
          @course-restart="restartPreview"
        />
        <UIDetailedLoading v-else class="flex-1" :percentage="0">
          <span>{{ $t({ en: 'Preparing preview...', zh: '准备预览中...' }) }}</span>
        </UIDetailedLoading>
      </template>
      <UICard v-else-if="open.view !== 'project'" class="min-w-0 flex-[1_1_0] flex flex-col overflow-hidden">
        <CourseConfigDoc v-if="open.view === 'course'" :project="project" :history="history" />
        <!-- Keyed so each page starts fresh. -->
        <CourseResourceGrid
          v-else-if="open.view === 'videos' || open.view === 'images'"
          :key="open.view"
          :project="project"
          :view="open.view"
          :history="history"
        />
        <template v-else>
          <UILoading v-if="codeEditorQuery.isLoading.value" />
          <UIError v-else-if="codeEditorQuery.error.value != null" :retry="codeEditorQuery.refetch">
            {{ $t(codeEditorQuery.error.value.userMessage) }}
          </UIError>
          <CourseTextDoc v-else-if="codeEditorQuery.data.value != null" />
        </template>
      </UICard>
      <!-- Always mounted, so the author's editor state outlives view switches and the preview; the host renders the
           Project Editor UI only while `active`. -->
      <component
        :is="projectEditorHost"
        v-model:editor-state="editorState"
        :project="project.project"
        :router="inProjectEditorRouter"
        :history="history"
        :active="!isPreviewRoute && open.view === 'project'"
      />
    </main>
  </section>
</template>
