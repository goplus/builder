<script setup lang="ts">
import { computed } from 'vue'

import { Cancelled, useMessageHandle } from '@/utils/exception'
import { composeQuery, QueryMode, useQueryV2 } from '@/utils/query'
import { path2PathSegments, useRouteQueryParamStr, useScopedRouterWithPathParam } from '@/utils/route'
import { usePageTitle } from '@/utils/utils'
import { cloudHelpers } from '@/models/common/cloud'
import { PlaygroundLessonProject } from '@/models/playground-lesson/project'
import { useSeries } from '@/stores/course-series'
import { useSignedIn } from '@/stores/user'
import {
  assertCourseInSeries,
  getNextSeriesCourse,
  requireCourseSeries
} from '@/components/tutorials/series-navigation'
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
const seriesID = useRouteQueryParamStr('series', '')
const signedIn = useSignedIn()
const seriesQuery = useSeries(() => seriesID.value || null, { mode: QueryMode.Snapshot })
const openCompletion = useModal(CoursePlaygroundCompletionModal)
const inPlaygroundRouter = useScopedRouterWithPathParam('inPlaygroundPath', () => props.inPlaygroundPath)
const sessionQuery = useQueryV2({
  queryFn: async (ctx) => {
    const { signal, reporter } = ctx
    if (!signedIn.isSignedIn) {
      await signedIn.signIn()
      throw new Cancelled('redirected to sign in')
    }
    const courseInput = { owner: props.ownerInput, name: props.nameInput }
    const series = requireCourseSeries(await composeQuery(ctx, seriesQuery))
    reporter.startAutoReport(1000, { signal })
    const serialized = await cloudHelpers.load(courseInput.owner, courseInput.name, true, signal)
    signal.throwIfAborted()
    assertCourseInSeries(series, serialized.metadata)

    const project = new PlaygroundLessonProject()
    project.disposeOnSignal(signal)
    await project.load(serialized, signal)
    signal.throwIfAborted()
    if (inPlaygroundRouter.currentPath.value.length === 0) {
      const path = path2PathSegments(project.config.inEditorPath)
      if (path.length > 0) await inPlaygroundRouter.push(path, { replace: true })
    }

    signal.throwIfAborted()
    const course = serialized.metadata
    const identity = { owner: course.owner, name: course.name, seriesID: series.id }
    tutorial.notifyPlaygroundCourseStarted(identity)
    signal.addEventListener('abort', () => tutorial.notifyPlaygroundCourseEnded(identity), { once: true })
    reporter.report(1)
    return { course, identity, project, series }
  },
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

const { fn: handleRestart } = useMessageHandle(
  async () => {
    const current = session.value
    if (current != null) await tutorial.startCourse(current.identity)
  },
  { en: 'Failed to restart course', zh: '重新开始课程失败' }
)

const { fn: handleCompleted } = useMessageHandle(
  async ({ feedback }: PlaygroundCourseCompletion) => {
    const completed = session.value
    if (completed == null) return
    tutorial.notifyPlaygroundCourseCompleted(completed.identity)
    const nextCourse = getNextSeriesCourse(completed.series, completed.course)
    const action = await openCompletion(
      {
        course: completed.project,
        hasNextCourse: nextCourse != null,
        feedback,
        exitLabel: { en: 'Back to course series', zh: '返回系列课程' }
      },
      { signal: completed.project.getSignal() }
    )
    if (completed.project.isDisposed) return
    if (action === 'retry') await tutorial.startCourse(completed.identity)
    if (action === 'next' && nextCourse != null) await tutorial.startCourse(nextCourse)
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
