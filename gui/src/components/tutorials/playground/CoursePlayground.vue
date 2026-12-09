<script setup lang="ts">
import { computed, shallowRef, useTemplateRef, watch } from 'vue'

import { ProgressCollector, type Progress } from '@/utils/progress'
import { composeQuery, followQuery, useQueryV2, type QueryRet } from '@/utils/query'
import { useProvideReadiness, useRegisterLoading } from '@/utils/readiness'
import { useRadar } from '@/utils/radar'
import type { IScopedRouter } from '@/utils/route'
import { useSpotlight } from '@/utils/spotlight'
import type { SpotlightOptions } from '@/utils/tutorial-framework'
import type { PlaygroundCourseProject } from '@/models/playground-course/project'
import { useCopilot } from '@/components/copilot/context'
import GameEditor from '@/components/editor/game/GameEditor.vue'
import type { ILocalCache } from '@/components/editor/common/editing'
import { useCreateGameEditorState } from '@/components/editor/game/editor-state'
import EditorNavbar from '@/components/editor/game/navbar/EditorNavbar.vue'
import NavbarExportProjectItem from '@/components/editor/common/navbar/NavbarExportProjectItem.vue'
import NavbarSaveProjectAsItem from '@/components/editor/game/navbar/NavbarSaveProjectAsItem.vue'

import { UIDetailedLoading, UIError, UIMenuGroup, useModal } from '@/components/ui'
import type { PlaygroundCourseCompletion, PlaygroundCoursePresentationOptions } from './program'
import CoursePlaygroundMessageModal from './CoursePlaygroundMessageModal.vue'
import CoursePlaygroundVideoModal from './CoursePlaygroundVideoModal.vue'
import { PlaygroundCourseSession } from './session'

const props = defineProps<{
  projectQueryRet: QueryRet<PlaygroundCourseProject>
  /** Navigation scoped to this Course Playground. */
  router: IScopedRouter
}>()

const emit = defineEmits<{
  courseProgressed: []
  courseCompleted: [completion: PlaygroundCourseCompletion]
  courseRestart: []
}>()

const copilot = useCopilot()
const radar = useRadar()
const spotlight = useSpotlight()
const openMessage = useModal(CoursePlaygroundMessageModal)
const openVideo = useModal(CoursePlaygroundVideoModal)

const presentation = {
  showPrelude(messages: string[], { buttonText, signal }: PlaygroundCoursePresentationOptions) {
    return openMessage({ contents: messages, buttonText, kind: 'prelude' }, { signal })
  },
  showMessage(content: string, { buttonText, signal }: PlaygroundCoursePresentationOptions) {
    return openMessage({ contents: [content], buttonText, kind: 'message' }, { signal })
  },
  showVideo(videoName: string, { buttonText, signal }: PlaygroundCoursePresentationOptions) {
    const video = session.value?.project.videos.find((video) => video.name === videoName)
    if (video == null) throw new Error(`Video ${videoName} not found`)
    return openVideo({ video, buttonText }, { signal })
  },
  async revealSpotlight(target: string, tip: string, options: SpotlightOptions) {
    const node = radar.select(target)
    if (node == null) {
      console.warn(`Tutorial Spotlight target not found: ${target}`)
      return
    }
    spotlight.reveal(node.getElement(), { tip, ...options })
  }
}

const noLocalCache: ILocalCache = {
  async load() {
    return null
  },
  async save() {},
  async clear() {}
}

const createEditorState = useCreateGameEditorState(noLocalCache)
const readiness = useProvideReadiness()
// TODO: Align the Playground with other editor pages by reusing their page layout and loading overlay,
// and following their query-based initialization and state management patterns.
// Query preparation completes when Session is constructed; Course startup continues separately.
const progress = shallowRef<Progress>({ percentage: 0, timeLeft: null, desc: null })
const progressCollector = new ProgressCollector()
progressCollector.onProgress((value) => {
  progress.value = value
})
const preparationReporter = progressCollector.getSubReporter(null, 0.5)
const startProgressReporter = progressCollector.getSubReporter({ en: 'Starting course...', zh: '启动课程中...' }, 0.5)

const sessionQueryRet: QueryRet<PlaygroundCourseSession> = useQueryV2({
  queryFn: async (ctx) => {
    startProgressReporter.report(0)
    const project = await composeQuery(ctx, props.projectQueryRet)
    ctx.signal.throwIfAborted()
    const editorState = createEditorState(project.project)
    editorState.disposeOnSignal(ctx.signal)
    editorState.editing.startEditing()
    editorState.syncWithRouter(props.router)
    const session = new PlaygroundCourseSession({
      project,
      editorState,
      copilot,
      presentation,
      readiness,
      startReporter: startProgressReporter
    })
    session.disposeOnSignal(ctx.signal)
    session.on('progressed', () => emit('courseProgressed'))
    session.on('completed', (completion) => emit('courseCompleted', completion))
    void session.start()
    ctx.reporter.report(1)
    return session
  },
  failureSummaryMessage: {
    en: 'Failed to start course',
    zh: '启动课程失败'
  }
})

const session = sessionQueryRet.data
const gameEditor = useTemplateRef<InstanceType<typeof GameEditor>>('gameEditor')
const editorQuery = followQuery(() => gameEditor.value?.initQuery)
watch([session, editorQuery.data], ([s, editor]) => s?.setCodeEditor(editor), { immediate: true })
const preparedQueryRet = useQueryV2({
  queryFn: (ctx) =>
    Promise.all([
      composeQuery(ctx, sessionQueryRet, [{ en: 'Loading course...', zh: '加载课程中...' }, 4]),
      composeQuery(ctx, editorQuery, [{ en: 'Loading editor...', zh: '加载编辑器中...' }])
    ])
})
watch(preparedQueryRet.progress, (value) => preparationReporter.report(value), { immediate: true })

function retryEditor() {
  sessionQueryRet.refetch()
  editorQuery.refetch({ failedOnly: true })
}

const error = computed(() => {
  if (sessionQueryRet.error.value != null) {
    return { exception: sessionQueryRet.error.value, retry: sessionQueryRet.refetch }
  }
  if (editorQuery.error.value != null) return { exception: editorQuery.error.value, retry: retryEditor }
  if (session.value?.error != null) {
    return { exception: session.value.error, retry: () => emit('courseRestart') }
  }
  return null
})
const preparing = computed(() => preparedQueryRet.isLoading.value || session.value?.starting === true)
const loading = computed(() => error.value == null && preparing.value)
const covered = computed(() => loading.value || error.value != null)
// The page waits for presentation, while this subtree's Host can become ready under the cover.
useRegisterLoading(loading)
</script>

<template>
  <section class="min-h-full w-full flex flex-col bg-grey-300">
    <header class="flex-none">
      <EditorNavbar
        :project="session?.project.project ?? null"
        :state="session?.editorState ?? null"
        :title="session == null ? undefined : session.project.metadata.displayName ?? ''"
      >
        <template #project-menu>
          <UIMenuGroup :disabled="session == null">
            <NavbarSaveProjectAsItem :state="session?.editorState ?? null" />
            <NavbarExportProjectItem :project="session?.project.project ?? null" />
          </UIMenuGroup>
        </template>
      </EditorNavbar>
    </header>
    <main class="relative flex-[1_1_0] flex p-4 pt-2">
      <div class="flex flex-1 min-w-0 gap-xl" :inert="covered">
        <GameEditor ref="gameEditor" :state="session?.editorState ?? null" />
      </div>
      <div
        v-if="covered"
        class="absolute inset-0 z-20 flex items-center justify-center bg-grey-300"
        :role="error != null ? 'alert' : 'status'"
      >
        <UIError v-if="error != null" :retry="error.retry">
          {{ $t(error.exception.userMessage) }}
        </UIError>
        <UIDetailedLoading v-else :percentage="progress.percentage">
          <span>{{ $t(progress.desc ?? { en: 'Preparing course...', zh: '准备课程中...' }) }}</span>
        </UIDetailedLoading>
      </div>
    </main>
  </section>
</template>
