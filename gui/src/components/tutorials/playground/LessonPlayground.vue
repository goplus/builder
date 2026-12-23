<script setup lang="ts">
import { useRegisterFeedbackContextProvider } from '@/components/feedback'
import { computed, shallowRef, useTemplateRef, watch } from 'vue'
import type { SpotlightOptions } from '@xbuilder/tutorial'

import { ProgressCollector, type Progress } from '@/utils/progress'
import { composeQuery, followQuery, useQueryV2, type QueryRet } from '@/utils/query'
import { useProvideReadiness, useRegisterLoading } from '@/utils/readiness'
import { useRadar } from '@/utils/radar'
import type { IScopedRouter } from '@/utils/route'
import { useSpotlight } from '@/utils/spotlight'
import type { PlaygroundLessonProject } from '@/models/playground-lesson/project'
import { useCopilot } from '@/components/copilot/context'
import GameEditor from '@/components/editor/game/GameEditor.vue'
import { noLocalCache } from '@/components/editor/common/editing'
import { useCreateGameEditorContext } from '@/components/editor/game/editor-state'
import EditorNavbar from '@/components/editor/game/navbar/EditorNavbar.vue'
import NavbarExportProjectItem from '@/components/editor/common/navbar/NavbarExportProjectItem.vue'
import NavbarSaveProjectAsItem from '@/components/editor/game/navbar/NavbarSaveProjectAsItem.vue'

import { UIDetailedLoading, UIError, UIMenuGroup, useModal } from '@/components/ui'
import type { PlaygroundLessonCompletion, PlaygroundLessonPresentationOptions } from './program'
import LessonPlaygroundMessageModal from './LessonPlaygroundMessageModal.vue'
import LessonPlaygroundVideoModal from './LessonPlaygroundVideoModal.vue'
import { PlaygroundLessonSession } from './session'

const props = defineProps<{
  projectQueryRet: QueryRet<PlaygroundLessonProject>
  /** Navigation scoped to this Lesson Playground. */
  router: IScopedRouter
}>()

const emit = defineEmits<{
  lessonProgressed: []
  lessonCompleted: [completion: PlaygroundLessonCompletion]
  lessonRestart: []
}>()

const copilot = useCopilot()
const radar = useRadar()
const spotlight = useSpotlight()
const openMessage = useModal(LessonPlaygroundMessageModal)
const openVideo = useModal(LessonPlaygroundVideoModal)

const presentation = {
  showPrelude(messages: string[], { buttonText, signal }: PlaygroundLessonPresentationOptions) {
    return openMessage({ contents: messages, buttonText, kind: 'prelude' }, { signal })
  },
  showMessage(content: string, { buttonText, signal }: PlaygroundLessonPresentationOptions) {
    return openMessage({ contents: [content], buttonText, kind: 'message' }, { signal })
  },
  showVideo(videoName: string, { buttonText, signal }: PlaygroundLessonPresentationOptions) {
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

const createEditorContext = useCreateGameEditorContext(noLocalCache)
const readiness = useProvideReadiness()
// TODO: Align the Playground with other editor pages by reusing their page layout and loading overlay,
// and following their query-based initialization and state management patterns.
// Query preparation completes when Session is constructed; Lesson startup continues separately.
const progress = shallowRef<Progress>({ percentage: 0, timeLeft: null, desc: null })
const progressCollector = new ProgressCollector()
progressCollector.onProgress((value) => {
  progress.value = value
})
const preparationReporter = progressCollector.getSubReporter(null, 0.5)
const startProgressReporter = progressCollector.getSubReporter(
  { en: 'Starting lesson...', zh: '正在开始这节课...' },
  0.5
)

const sessionQueryRet: QueryRet<PlaygroundLessonSession> = useQueryV2({
  queryFn: async (ctx) => {
    startProgressReporter.report(0)
    const project = await composeQuery(ctx, props.projectQueryRet)
    ctx.signal.throwIfAborted()
    const context = createEditorContext(project.project)
    context.state.disposeOnSignal(ctx.signal)
    context.editing.disposeOnSignal(ctx.signal)
    context.editing.startEditing()
    context.state.syncWithRouter(props.router)
    const session = new PlaygroundLessonSession({
      project,
      context,
      copilot,
      presentation,
      readiness,
      startReporter: startProgressReporter
    })
    session.disposeOnSignal(ctx.signal)
    session.on('progressed', () => emit('lessonProgressed'))
    session.on('completed', (completion) => emit('lessonCompleted', completion))
    void session.start()
    ctx.reporter.report(1)
    return session
  },
  failureSummaryMessage: {
    en: 'Failed to start lesson',
    zh: '无法开始这节课'
  }
})

const session = sessionQueryRet.data
const gameEditor = useTemplateRef<InstanceType<typeof GameEditor>>('gameEditor')
const editorQuery = followQuery(() => gameEditor.value?.initQuery)
useRegisterFeedbackContextProvider(() => {
  const current = session.value
  if (current == null) return null
  const editor = current.context
  return {
    signal: current.getSignal(),
    collect: () => ({
      project: editor.project,
      outputs: editor.state.runtime.outputSnapshot,
      codeEditor: editorQuery.data.value
    })
  }
})
watch([session, editorQuery.data], ([s, editor]) => s?.setCodeEditor(editor), { immediate: true })
const preparedQueryRet = useQueryV2({
  queryFn: (ctx) =>
    Promise.all([
      composeQuery(ctx, sessionQueryRet, [{ en: 'Loading lesson...', zh: '正在加载这节课...' }, 4]),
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
    return { exception: session.value.error, retry: () => emit('lessonRestart') }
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
        :context="session?.context ?? null"
        :title="session == null ? undefined : session.project.metadata.displayName ?? ''"
      >
        <template #project-menu>
          <UIMenuGroup :disabled="session == null">
            <NavbarSaveProjectAsItem :context="session?.context ?? null" />
            <NavbarExportProjectItem :project="session?.project.project ?? null" />
          </UIMenuGroup>
        </template>
      </EditorNavbar>
    </header>
    <main class="relative flex-[1_1_0] flex p-4 pt-2">
      <div class="flex flex-1 min-w-0 gap-xl" :inert="covered">
        <GameEditor ref="gameEditor" :context="session?.context ?? null" />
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
          <span>{{ $t(progress.desc ?? { en: 'Preparing lesson...', zh: '正在准备这节课...' }) }}</span>
        </UIDetailedLoading>
      </div>
    </main>
  </section>
</template>
