<script setup lang="ts">
import { computed } from 'vue'

import { Cancelled, useMessageHandle } from '@/utils/exception'
import { composeQuery, QueryMode, useQuery } from '@/utils/query'
import { path2PathSegments, useRouteQueryParamStr, useScopedRouterWithPathParam } from '@/utils/route'
import { usePageTitle } from '@/utils/utils'
import { getNextSeriesCourse, loadCourseForLearning } from '@/components/tutorials/series-navigation'
import { PlaygroundCourseProject } from '@/models/playground-course/project'
import { useSeries } from '@/stores/course-series'
import { useSignedIn } from '@/stores/user'
import CoursePlayground from '@/components/tutorials/playground/CoursePlayground.vue'
import CoursePlaygroundCompletionModal from '@/components/tutorials/playground/CoursePlaygroundCompletionModal.vue'
import type { PlaygroundCourseCompletion } from '@/components/tutorials/playground/program'
import { useTutorial } from '@/components/tutorials/tutorial'
import { useModal } from '@/components/ui'

const props = defineProps<{
  ownerInput: string
  nameInput: string
  inPlaygroundPath: string | string[]
}>()

const tutorial = useTutorial()
const signedIn = useSignedIn()
const seriesID = useRouteQueryParamStr('series', '')
const seriesSnapshot = useSeries(() => (signedIn.isSignedIn ? seriesID.value || null : null), {
  mode: QueryMode.Snapshot
})
const openCompletion = useModal(CoursePlaygroundCompletionModal)
const inPlaygroundRouter = useScopedRouterWithPathParam('inPlaygroundPath', () => props.inPlaygroundPath)
const sessionQuery = useQuery({
  queryKey: () => [props.ownerInput, props.nameInput, seriesID.value, signedIn.username],
  queryFn: async (ctx) => {
    const { signal, reporter } = ctx
    if (!signedIn.isSignedIn) {
      await signedIn.signIn()
      throw new Cancelled('redirected to sign in')
    }
    reporter.startAutoReport(1000, { signal })
    const { course: serialized, series } = await loadCourseForLearning(
      props.ownerInput,
      props.nameInput,
      composeQuery(ctx, seriesSnapshot),
      signal
    )

    const project = new PlaygroundCourseProject()
    project.disposeOnSignal(signal)
    await project.load(serialized, signal)
    signal.throwIfAborted()
    if (inPlaygroundRouter.currentPath.value.length === 0) {
      const path = path2PathSegments(project.config.inEditorPath)
      if (path.length > 0) await inPlaygroundRouter.push(path, { replace: true })
    }

    signal.throwIfAborted()
    const course = serialized.metadata
    const identity = { owner: course.owner, name: course.name, seriesID: series?.id ?? null }
    tutorial.notifyPlaygroundProjectStarted(identity)
    signal.addEventListener('abort', () => tutorial.notifyPlaygroundCourseEnded(identity), { once: true })
    reporter.report(1)
    return { course, identity, project, series }
  },
  mode: QueryMode.BlockingRefresh,
  failureSummaryMessage: { en: 'Failed to start course', zh: '启动课程失败' }
})

const session = sessionQuery.data
const projectQueryRet = { ...sessionQuery, data: computed(() => session.value?.project ?? null) }
usePageTitle(() => {
  const title = session.value?.course.displayName
  const page = { en: 'Course', zh: '课程' }
  return title == null ? page : [{ en: title, zh: title }, page]
})

function handleProgressed() {
  if (session.value != null) tutorial.notifyPlaygroundCourseProgressed(session.value.identity)
}

const { fn: handleRestart } = useMessageHandle(() => tutorial.restartCurrentCourse(), {
  en: 'Failed to restart course',
  zh: '重新开始课程失败'
})

const { fn: handleCompleted } = useMessageHandle(
  async ({ feedback }: PlaygroundCourseCompletion) => {
    const completed = session.value
    if (completed == null) return
    const { owner, name, displayName } = completed.course
    tutorial.notifyPlaygroundCourseCompleted(completed.identity)
    const action = await openCompletion(
      { course: { owner, name, title: displayName }, series: completed.series ?? undefined, feedback },
      { signal: completed.project.getSignal() }
    )
    if (completed.project.isDisposed) return
    if (action === 'retry') await tutorial.restartCurrentCourse()
    if (action === 'next' && completed.series != null) {
      const next = getNextSeriesCourse(completed.series, completed.course)
      if (next != null) await tutorial.startCourse(next, completed.series.id)
    }
    if (action === 'exit') await tutorial.endCurrentCourse()
  },
  { en: 'Failed to handle course completion', zh: '处理课程完成失败' }
)
</script>

<template>
  <CoursePlayground
    :project-query-ret="projectQueryRet"
    :router="inPlaygroundRouter"
    @course-progressed="handleProgressed"
    @course-completed="handleCompleted"
    @course-restart="handleRestart"
  />
</template>
