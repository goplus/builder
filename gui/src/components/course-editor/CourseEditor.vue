<script setup lang="ts">
/**
 * Editor for one Playground Course: the course's views, switched from an activity bar, with the embedded project's
 * editor kept mounted throughout, plus saving, unsaved-change tracking, the leave guards and the learner preview.
 */
import { isEqual } from 'lodash'
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, useId, useTemplateRef, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { Cancelled, DefaultException, useMessageHandle } from '@/utils/exception'
import { createResolvedQueryRet } from '@/utils/query'
import { makeChildScopedRouter, path2PathSegments, type IScopedRouter, type PathSegments } from '@/utils/route'
import { useI18n } from '@/utils/i18n'
import { getCourse, type PlaygroundCourse } from '@/apis/course'
import type { CourseSeries } from '@/apis/course-series'
import { getCourseManagementRoute } from '@/apps/xbuilder/router'
import { saveFiles } from '@/models/common/cloud'
import type { Files } from '@/models/common/file'
import { TutorialProject } from '@/models/tutorial/project'
import { useUpdateCourse } from '@/stores/course'
import { useCopilot } from '@/components/copilot/context'
import type { SessionExported } from '@/components/copilot/copilot'
import type { EditorState } from '@/components/editor/game/editor-state'
import { History } from '@/components/editor/common/history'
import EditorHistoryButtons from '@/components/editor/common/navbar/EditorHistoryButtons.vue'
import EditorModeSwitch from '@/components/editor/common/navbar/EditorModeSwitch.vue'
import NavbarWrapper from '@/components/navbar/NavbarWrapper.vue'
import TutorialControlPanel from '@/components/tutorials/TutorialControlPanel.vue'
import CoursePlayground from '@/components/tutorials/playground/CoursePlayground.vue'
import CoursePlaygroundCompletionModal from '@/components/tutorials/playground/CoursePlaygroundCompletionModal.vue'
import type { PlaygroundCourseCompletion } from '@/components/tutorials/playground/program'
import { findCourseDuplicationDemo } from '@/components/course/management/duplication-demo'
import {
  UIButton,
  UICard,
  UIDetailedLoading,
  UIDropdownWithTooltip,
  UIError,
  UIIcon,
  UILoading,
  UITag,
  useConfirmDialogWithResult,
  useMessage,
  useModal
} from '@/components/ui'
import CourseActivityBar from './CourseActivityBar.vue'
import CourseConfigDoc from './CourseConfigDoc.vue'
import CourseResourceGrid from './CourseResourceGrid.vue'
import CourseTextDoc from './CourseTextDoc.vue'
import { useCourseCodeEditor } from './code-editor'
import { useCourseEditorCopilot } from './copilot'
import { getProjectEditorHost } from './project'
import { getChangedPaths, getDirtyViews, getViewPath, resolveView, type CourseView } from './course-views'

const props = defineProps<{
  course: PlaygroundCourse
  series: CourseSeries
  /** The author's working copy, already loaded. Its owner disposes it, not the editor. */
  project: TutorialProject
  /** Navigation scoped to this Course Editor. */
  router: IScopedRouter
  /** Frontend demo persistence; skips uploads and backend writes. */
  saveLocally?: ((files: Files) => PlaygroundCourse) | null
}>()

const emit = defineEmits<{
  /** The course as returned by the backend after a successful save. */
  saved: [course: PlaygroundCourse]
}>()

const { t } = useI18n()
const m = useMessage()
const confirm = useConfirmDialogWithResult()
const openCompletion = useModal(CoursePlaygroundCompletionModal)
const copilot = useCopilot()
const updateCourse = useUpdateCourse()
const courseListID = useId()
const courseListTrigger = useTemplateRef<HTMLButtonElement>('courseListTrigger')
const duplicationDemo = computed(() => findCourseDuplicationDemo(props.course))

const config = computed(() => {
  const config = props.project.config
  if (config == null) throw new Error('Tutorial project has not been loaded')
  return config
})
const projectEditorHost = computed(() => getProjectEditorHost(config.value.project.type))

/** Reported by the project editor host; null until the host has initialized it. */
const editorState = shallowRef<EditorState | null>(null)

// One history for the whole course, the embedded project included, which the project's editor records into too: an
// edit touching both (importing a project, say) is one step, and undoing never leaves them out of step.
const history = new History({
  mutex: { runExclusive: (job) => props.project.runExclusive(job) },
  exportFiles: () => props.project.exportFiles(),
  loadFiles: (files) => props.project.loadFiles(files)
})

const codeEditorQuery = useCourseCodeEditor(() => props.project, history)

const editPathPrefix = 'edit'
const previewPathPrefix = 'preview'

const isPreviewRoute = computed(() => props.router.currentPath.value[0] === previewPathPrefix)
const inEditorRouter = makeChildScopedRouter(props.router, [editPathPrefix])
const resolved = computed(() => resolveView(inEditorRouter.currentPath.value))
const open = computed(() => resolved.value.open)
const inProjectEditorRouter = makeChildScopedRouter(inEditorRouter, ['project'])
const inPreviewRouter = makeChildScopedRouter(props.router, [previewPathPrefix])

// Silent while previewing: there the Copilot belongs to the learner's session and must see what a learner's would.
useCourseEditorCopilot(
  () => props.project,
  () => open.value,
  () => isPreviewRoute.value
)

function openView(view: CourseView) {
  return props.router.push([editPathPrefix, ...getViewPath(view)])
}

// Keep the URL saying what is on screen: a path inside a view (a single video, as earlier versions addressed one) or
// one no view edits is replaced by the path of the view that shows it. Not on the preview route, whose path belongs
// to the playground.
watch(
  () =>
    isPreviewRoute.value || isEqual([editPathPrefix, ...resolved.value.path], props.router.currentPath.value)
      ? null
      : resolved.value.path,
  (target) => {
    if (target != null) void props.router.push([editPathPrefix, ...target], { replace: true })
  },
  { immediate: true }
)

const dirty = ref(false)
/** Bumped on every edit, so a save can tell whether edits happened after its snapshot was taken. */
const revision = ref(0)
// `exportFiles()` reads every record of the model, so watching it captures all edits. It builds a new map on every
// call; through this computed each edit builds one, shared by the unsaved flag and the per-view marks.
const exportedFiles = computed(() => props.project.exportFiles())
watch(exportedFiles, () => {
  dirty.value = true
  revision.value++
})

// Per-view unsaved marks compare records with the baseline taken at load and after every successful save, so a save
// made while editing still shows what remains unsaved. Generated records keep their identity while their source is
// unchanged, so comparing `File` instances is enough.
const filesBaseline = shallowRef<Files>(exportedFiles.value)
const changedPaths = computed(() => getChangedPaths(filesBaseline.value, exportedFiles.value))
const dirtyViews = computed(() => getDirtyViews(changedPaths.value, config.value.project.root))

// Saving blocks the editor (mask + route guards) so nothing changes underneath the upload. The abort
// controller is the safety net for the paths that bypass the guards (programmatic session end, page close):
// a save that outlives its session must never publish its stale snapshot.
let saveController: AbortController | null = null

async function save(signal: AbortSignal) {
  await props.project.runExclusive(() =>
    Promise.all(props.project.videos.map((video) => video.ensureDimensions(signal)))
  )
  signal.throwIfAborted()
  // Unlike `exportFiles()`, `export()` waits for in-flight transactions of the course and its embedded project.
  const { files } = await props.project.export()
  const savedRevision = revision.value
  let saved: PlaygroundCourse
  if (props.saveLocally != null) saved = props.saveLocally(files)
  else {
    const { fileCollection } = await saveFiles(files, signal)
    signal.throwIfAborted()
    // Only the content is written; title and thumbnail belong to course management.
    saved = (await updateCourse(props.course.id, { content: fileCollection }, signal)) as PlaygroundCourse
  }
  if (revision.value === savedRevision) dirty.value = false
  filesBaseline.value = files
  // Pick up metadata edited elsewhere in the meantime, and the time of this save.
  props.project.setMetadata({ title: saved.title, thumbnail: saved.thumbnail, updatedAt: saved.updatedAt })
  emit('saved', saved)
}

const handleSave = useMessageHandle(
  async () => {
    const controller = new AbortController()
    saveController = controller
    try {
      await m.withLoading(save(controller.signal), t({ en: 'Saving course...', zh: '保存课程中...' }))
    } finally {
      // Defensive: the mask prevents overlapping saves.
      if (saveController === controller) saveController = null
    }
  },
  { en: 'Failed to save course', zh: '保存课程失败' },
  { en: 'Course saved', zh: '课程已保存' }
)
const saving = computed(() => handleSave.isLoading.value)

// Preview runs the real Tutorial lifecycle on a snapshot of the author's current work, so learner-side
// edits and course execution never touch the working copy. The playground drives its scoped editor path;
// entering and leaving preview, also through browser history, drives the state below.
const preview = shallowRef<TutorialProject | null>(null)
const previewProjectQueryRet = createResolvedQueryRet(preview)
// The editor owns every snapshot it hands the playground, which runs it but does not dispose it: one taken off
// the screen is disposed once the playground has unmounted, and the one on screen when the editor goes, in
// `onUnmounted`.
watch(preview, (_, previous) => {
  if (previous != null) void nextTick(() => previous.dispose())
})
/** Why the preview could not start; errors while it runs are shown by the playground. */
const previewError = ref<Error | null>(null)

// A preview is a walk along the series: it starts at the course being edited and "Learn next course" in the
// completion modal moves it on, the way a learner goes from one course to the next. Only the course being
// edited has a working copy; the ones after it are shown as they were saved.
/** The course the preview is showing or trying to show. A failed load leaves it there, so a retry retries it. */
const previewCourseID = ref(props.course.id)
/** The course the preview is running, assigned once its snapshot has loaded. */
const previewCourse = shallowRef<PlaygroundCourse>(props.course)
/** The editing route to return to; null when the preview was entered by URL or history. */
let editorRouteBeforePreview: PathSegments | null = null

/**
 * Starting a preview load takes the next number; leaving the preview bumps it. A load whose number is no longer
 * current when it finishes was superseded (exit, re-enter, unmount) and is discarded.
 */
let previewGeneration = 0

/**
 * Whether work started for preview `generation` still belongs to the preview on screen. What a preview the author
 * has left produces must not reach the one they are in now, even when it is the same course entered again.
 */
function isCurrentPreview(generation: number) {
  return generation === previewGeneration
}

/**
 * Load a snapshot of the working copy for the playground to run. A failed or superseded load is disposed here; a
 * delivered one once it leaves `preview`.
 * @throws `Cancelled` when the preview moved on while loading.
 */
async function loadPreviewSnapshot(generation: number) {
  const snapshot = new TutorialProject()
  try {
    await snapshot.load(await props.project.export())
  } catch (error) {
    snapshot.dispose()
    throw error
  }
  if (!isCurrentPreview(generation)) {
    snapshot.dispose()
    throw new Cancelled('preview superseded')
  }
  return snapshot
}

const handlePreview = useMessageHandle(
  async () => {
    // Load before navigating: a failure leaves the route alone, and the route watcher finds `preview` set instead of
    // loading a second snapshot. A superseded load rejects with `Cancelled`, which the wrapper swallows.
    const snapshot = await loadPreviewSnapshot(++previewGeneration)
    previewError.value = null
    preview.value = snapshot
    editorRouteBeforePreview = inEditorRouter.currentPath.value
    await props.router.push([previewPathPrefix, ...getConfiguredPath(snapshot)])
  },
  { en: 'Failed to start preview', zh: '启动预览失败' }
)

/** Where a learner starting the course lands, as in-editor path segments. */
function getConfiguredPath(snapshot: TutorialProject) {
  return path2PathSegments(snapshot.config?.inEditorPath ?? '')
}

/**
 * Point the preview route at `snapshot`'s configured path, without a history entry. The playground opens the
 * project at the route's path and no longer applies the configured one itself.
 * @throws `Cancelled` when the preview moved on during the navigation; the snapshot is disposed on any throw.
 */
async function openPreviewAtConfiguredPath(snapshot: TutorialProject, generation: number) {
  try {
    await inPreviewRouter.push(getConfiguredPath(snapshot), { replace: true })
  } catch (error) {
    snapshot.dispose()
    throw error
  }
  if (!isCurrentPreview(generation)) {
    snapshot.dispose()
    throw new Cancelled('preview superseded')
  }
}

/**
 * Start a preview the route asks for without `handlePreview` (typed URL, reload, browser history, or a retry).
 * Errors are shown in place rather than as a toast, since no button triggered this.
 */
async function enterPreviewFromRoute() {
  const generation = ++previewGeneration
  try {
    const snapshot = await loadPreviewSnapshot(generation)
    // No path inside the project (a typed URL, say): start where a learner would.
    if (inPreviewRouter.currentPath.value.length === 0) await openPreviewAtConfiguredPath(snapshot, generation)
    previewError.value = null
    preview.value = snapshot
  } catch (error) {
    // A load superseded while it ran, or one that failed after the author had left it, must not replace a preview
    // that is running fine.
    if (error instanceof Cancelled || !isCurrentPreview(generation)) return
    previewError.value = error instanceof Error ? error : new Error(String(error))
  }
}

/**
 * Load a saved course of the series as learners get it: only the course being edited is previewed from unsaved
 * work.
 * @throws `Cancelled` when the preview moved on while loading.
 */
async function loadSavedCourseSnapshot(courseID: string, generation: number) {
  const demo = duplicationDemo.value
  const course =
    demo == null ? await getCourse(courseID) : demo.data.value.courses.find((course) => course.id === courseID)
  if (course == null) throw new Error('Course not found')
  // A series holds courses of one kind, so this only fires on data the playground could not run anyway.
  if (course.kind !== 'playground') {
    throw new DefaultException({
      en: `Course "${course.title}" is not a Playground Course`,
      zh: `课程"${course.title}"不是目标式课程`
    })
  }
  const localFiles = demo?.getFiles(courseID) ?? null
  let snapshot: TutorialProject
  if (localFiles == null) snapshot = await TutorialProject.load(course)
  else {
    snapshot = new TutorialProject()
    try {
      await snapshot.load({ metadata: course, files: localFiles })
    } catch (error) {
      snapshot.dispose()
      throw error
    }
  }
  if (!isCurrentPreview(generation)) {
    snapshot.dispose()
    throw new Cancelled('preview superseded')
  }
  return { course, snapshot }
}

/**
 * Start a course of the series from the beginning, as a learner starting it does: the course being edited from the
 * working copy, the others as they were saved. Failures are shown in the preview pane, as no button triggered this.
 */
async function startPreviewedCourse(courseID: string) {
  const generation = ++previewGeneration
  previewCourseID.value = courseID
  previewError.value = null
  // Take the running course off the screen first, so its playground unmounts (and its snapshot is disposed)
  // before another one can be published.
  preview.value = null
  await nextTick()
  try {
    const { course, snapshot } =
      courseID === props.course.id
        ? { course: props.course, snapshot: await loadPreviewSnapshot(generation) }
        : await loadSavedCourseSnapshot(courseID, generation)
    // The route still says where the previous run was; this one starts where a learner would.
    await openPreviewAtConfiguredPath(snapshot, generation)
    previewCourse.value = course
    preview.value = snapshot
  } catch (error) {
    // Only the preview on screen shows its errors (see `enterPreviewFromRoute`).
    if (error instanceof Cancelled || !isCurrentPreview(generation)) return
    previewError.value = error instanceof Error ? error : new Error(String(error))
  }
}

/** Retry what the preview pane failed to show: the working copy, or the saved course the walk had reached. */
function retryPreview() {
  if (previewCourseID.value === props.course.id) return enterPreviewFromRoute()
  return startPreviewedCourse(previewCourseID.value)
}

function restartPreview() {
  return startPreviewedCourse(previewCourse.value.id)
}

/** The course after the previewed one, or null at the end of the series or if the course has left it since. */
function nextCourseID(): string | null {
  const ids = props.series.courseIDs
  const index = ids.indexOf(previewCourse.value.id)
  if (index < 0 || index === ids.length - 1) return null
  return ids[index + 1]
}

// The title comes from the snapshot, so the course being edited is named by its unsaved title.
const previewBannerText = computed(() => {
  const title = preview.value?.title
  if (title == null) return { en: 'Previewing the course as a learner', zh: '正在以学习者视角预览课程' }
  return { en: `Previewing "${title}" as a learner`, zh: `正在以学习者视角预览"${title}"` }
})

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
      // Any load still in flight belongs to a preview that is over: let it discard its snapshot.
      const generation = ++previewGeneration
      preview.value = null
      previewError.value = null
      // Wait for DockedCopilotUI's onUnmounted to re-enable global UI so open/close restore the global panel.
      void nextTick(() => {
        if (isCurrentPreview(generation) && !isPreviewRoute.value) restoreAuthorCopilot()
      })
      return
    }
    // This runs before the playground mounts and its runner replaces the copilot session.
    stashAuthorCopilot()
    previewCourseID.value = props.course.id
    previewCourse.value = props.course
    // `handlePreview` already set the snapshot; otherwise load it from the route.
    if (preview.value == null) void enterPreviewFromRoute()
  },
  { immediate: true }
)

function exitPreview() {
  // Consume the remembered route so a later, URL-entered preview does not reuse a stale target.
  const target = editorRouteBeforePreview
  editorRouteBeforePreview = null
  return props.router.push([editPathPrefix, ...(target ?? [])])
}

async function handlePreviewCompleted(completion: PlaygroundCourseCompletion) {
  // The modal can outlive its preview: the browser's Back button does not close it, so the author may leave the
  // preview, and even enter it again, while it is open. Its answer must then neither walk on nor end the one on screen.
  const generation = previewGeneration
  const action = await openCompletion({
    course: previewCourse.value,
    series: props.series,
    feedback: completion.feedback
  })
  if (action === 'continueEditing') return
  if (!isCurrentPreview(generation)) return
  if (action === 'retry') return restartPreview()
  const next = action === 'next' ? nextCourseID() : null
  if (next != null) return startPreviewedCourse(next)
  await exitPreview()
}

function confirmDiscardingUnsavedChanges() {
  // Leaving mid-save could publish a stale snapshot or lose the result.
  if (saving.value) {
    m.warning(t({ en: 'The course is being saved, please wait', zh: '课程正在保存，请稍候' }))
    return false
  }
  if (!dirty.value) return true
  return confirm({
    title: t({ en: 'Leave course editor', zh: '离开课程编辑器' }),
    content: t({
      en: 'Unsaved changes to the course will be lost if you leave now. Are you sure to leave?',
      zh: '若现在离开，课程的未保存修改将会丢失。确定要离开吗？'
    }),
    cancelText: t({ en: 'Keep editing', zh: '继续编辑' }),
    confirmText: t({ en: 'Leave', zh: '离开' })
  })
}

defineExpose({ confirmDiscardingUnsavedChanges })

// Closing or reloading the tab bypasses the router guard.
function handleBeforeUnload(event: BeforeUnloadEvent) {
  if (dirty.value || saving.value) event.preventDefault()
}

function handleSaveShortcut(event: KeyboardEvent) {
  const { metaKey, ctrlKey, key } = event
  if ((metaKey || ctrlKey) && key.toLowerCase() === 's') {
    // Suppress the browser's "save page" dialog even when there is nothing to save.
    event.preventDefault()
    if (dirty.value && !saving.value) handleSave.fn()
  }
}

onMounted(() => {
  window.addEventListener('beforeunload', handleBeforeUnload)
  window.addEventListener('keydown', handleSaveShortcut)
})

onUnmounted(() => {
  // Orphan any preview load in flight. The playground has unmounted by now, so the snapshot on screen can be
  // disposed right away.
  previewGeneration++
  preview.value?.dispose()
  // Leaving the editor from the preview route: the author's copilot must not stay replaced by the learner's.
  restoreAuthorCopilot()
  window.removeEventListener('beforeunload', handleBeforeUnload)
  window.removeEventListener('keydown', handleSaveShortcut)
  // With `Cancelled` as the abort reason, `useMessageHandle` treats the rejection as a cancellation (no error toast).
  saveController?.abort(new Cancelled('unmounted'))
})
</script>

<template>
  <section
    v-radar="{
      name: 'course-editor',
      desc: 'Editor for a Playground Course: its views, the open one and the preview'
    }"
    class="relative min-h-full w-full flex flex-col bg-grey-300"
  >
    <UILoading
      v-radar="{ name: 'saving-mask', desc: 'Covers the editor while the course is being saved' }"
      class="z-50"
      cover
      :visible="saving"
    />
    <header class="flex-none">
      <div
        v-if="isPreviewRoute"
        v-radar="{
          name: 'preview-banner',
          desc: 'Shows that the course is being previewed, with a button to go back to the editor'
        }"
        class="flex items-center gap-3 bg-primary-100 px-4 py-1 text-sm"
      >
        <span class="flex-1 truncate">{{ $t(previewBannerText) }}</span>
        <UIButton
          v-radar="{ name: 'back-to-editor-button', desc: 'Click to stop previewing and return to the course editor' }"
          type="secondary"
          size="small"
          @click="exitPreview"
        >
          {{ $t({ en: 'Back to editor', zh: '返回编辑器' }) }}
        </UIButton>
      </div>
      <NavbarWrapper v-else>
        <template #left>
          <EditorHistoryButtons :history="history" />
          <UIDropdownWithTooltip placement="bottom-start">
            <template #trigger="{ dropdownVisible }">
              <button
                ref="courseListTrigger"
                v-radar="{
                  name: 'course-list-button',
                  desc: 'Open the course list to switch to another course in the series'
                }"
                type="button"
                class="h-full flex flex-none cursor-pointer items-center gap-1 border-none bg-transparent px-3 text-inherit hover:bg-grey-400 focus-visible:outline-2 focus-visible:outline-primary-main focus-visible:-outline-offset-2"
                :class="{ 'bg-grey-400': dropdownVisible }"
                :aria-expanded="dropdownVisible"
                :aria-controls="courseListID"
                :disabled="saving"
              >
                <UIIcon class="h-5 w-5" type="list" aria-hidden="true" />
                <UIIcon class="h-2 w-2" type="arrowMini" aria-hidden="true" />
              </button>
            </template>
            <template #dropdown-content>
              <TutorialControlPanel
                :id="courseListID"
                :editing-course="{ id: course.id, seriesID: series.id }"
                :authored-series="duplicationDemo?.data.value ?? null"
                @keydown.esc="courseListTrigger?.focus()"
              />
            </template>
            <template #tooltip-content>{{ $t({ en: 'Switch course', zh: '切换课程' }) }}</template>
          </UIDropdownWithTooltip>
        </template>
        <template #center>
          <div
            v-radar="{
              name: 'course-title',
              desc: 'Title of the course being edited, its series and unsaved state'
            }"
            class="flex min-w-0 items-center gap-2"
          >
            <span class="truncate font-semibold">{{ project.title }}</span>
            <RouterLink
              v-radar="{ name: 'series-link', desc: 'Link to the series in course management' }"
              class="max-w-40 truncate text-sm text-grey-700 hover:text-primary-main"
              :title="series.title"
              :to="getCourseManagementRoute(series.id)"
            >
              {{ series.title }}
            </RouterLink>
            <UITag v-if="dirty">{{ $t({ en: 'Unsaved', zh: '未保存' }) }}</UITag>
          </div>
        </template>
        <template #right>
          <EditorModeSwitch v-if="open.view === 'project' && editorState != null" :state="editorState" />
          <UIButton
            v-radar="{ name: 'preview-button', desc: 'Click to preview the course as a learner' }"
            class="mr-2"
            type="secondary"
            size="small"
            :disabled="saving"
            :loading="handlePreview.isLoading.value"
            @click="handlePreview.fn"
          >
            {{ $t({ en: 'Preview', zh: '预览' }) }}
          </UIButton>
          <UIButton
            v-radar="{ name: 'save-button', desc: 'Click to save the course' }"
            class="mr-3"
            type="primary"
            size="small"
            :disabled="!dirty"
            :loading="saving"
            @click="handleSave.fn"
          >
            {{ $t({ en: 'Save', zh: '保存' }) }}
          </UIButton>
        </template>
      </NavbarWrapper>
    </header>
    <!-- No left padding when editing, so the activity bar meets the window's edge. -->
    <main class="flex-[1_1_0] flex" :class="isPreviewRoute ? 'flex-col' : 'gap-xl p-4 pt-2 pl-0'">
      <CourseActivityBar v-if="!isPreviewRoute" :open="open.view" :dirty-views="dirtyViews" @select="openView" />
      <template v-if="isPreviewRoute">
        <UIError v-if="previewError != null" class="flex-1" :retry="retryPreview">
          {{ previewError.message }}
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
