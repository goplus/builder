<script setup lang="ts">
import { computed } from 'vue'

import { Cancelled, useMessageHandle } from '@/utils/exception'
import { composeQuery, QueryMode, useQueryV2 } from '@/utils/query'
import { path2PathSegments, useRouteQueryParamStr, useScopedRouterWithPathParam } from '@/utils/route'
import { usePageTitle } from '@/utils/utils'
import { FS } from '@/models/common/fs'
import { useCloudStorage } from '@/stores/cloud'
import { cloudKey } from '@/models/project'
import { PlaygroundLessonProject } from '@/models/playground-lesson/project'
import { useCourse } from '@/stores/course'
import { useSignedIn } from '@/stores/user'
import { assertLessonInCourse, getNextLesson, requireCourse } from '@/components/tutorials/lesson-navigation'
import LessonPlayground from '@/components/tutorials/playground/LessonPlayground.vue'
import LessonPlaygroundCompletionModal from '@/components/tutorials/playground/LessonPlaygroundCompletionModal.vue'
import type { PlaygroundLessonCompletion } from '@/components/tutorials/playground/program'
import { useTutorial } from '@/components/tutorials/tutorial'
import { useModal } from '@/components/ui'

const props = defineProps<{
  ownerInput: string
  nameInput: string
  inPlaygroundPath: string | string[]
}>()

const tutorial = useTutorial()
const courseID = useRouteQueryParamStr('course', '')
const signedIn = useSignedIn()
const cloudStorage = useCloudStorage()
const courseQuery = useCourse(() => courseID.value || null, { mode: QueryMode.Snapshot })
const openCompletion = useModal(LessonPlaygroundCompletionModal)
const inPlaygroundRouter = useScopedRouterWithPathParam('inPlaygroundPath', () => props.inPlaygroundPath)
const sessionQuery = useQueryV2({
  queryFn: async (ctx) => {
    const { signal, reporter } = ctx
    if (!signedIn.isSignedIn) {
      await signedIn.signIn()
      throw new Cancelled('redirected to sign in')
    }
    const lessonInput = { owner: props.ownerInput, name: props.nameInput }
    const course = requireCourse(await composeQuery(ctx, courseQuery))
    reporter.startAutoReport(1000, { signal })
    const cloudRecord = await cloudStorage.open(lessonInput.owner, lessonInput.name, signal)
    signal.throwIfAborted()
    assertLessonInCourse(course, cloudRecord.data)

    const project = new PlaygroundLessonProject(new FS(), cloudKey(cloudRecord.data.id))
    project.disposeOnSignal(signal)
    await project.load(await cloudRecord.read(), signal)
    signal.throwIfAborted()
    if (inPlaygroundRouter.currentPath.value.length === 0) {
      const path = path2PathSegments(project.config.inEditorPath)
      if (path.length > 0) await inPlaygroundRouter.push(path, { replace: true })
    }

    signal.throwIfAborted()
    const lesson = cloudRecord.data
    const identity = { owner: lesson.owner, name: lesson.name, courseID: course.id }
    tutorial.notifyPlaygroundLessonStarted(identity)
    signal.addEventListener('abort', () => tutorial.notifyPlaygroundLessonEnded(identity), { once: true })
    reporter.report(1)
    return { lesson, identity, project, course }
  },
  failureSummaryMessage: { en: 'Failed to start lesson', zh: '无法开始这节课' }
})

const session = sessionQuery.data
const projectQueryRet = { ...sessionQuery, data: computed(() => session.value?.project ?? null) }
usePageTitle(() => {
  const title = session.value?.project.displayName
  const page = { en: 'Lesson', zh: '学习' }
  return title == null ? page : [{ en: title, zh: title }, page]
})

function handleProgressed() {
  if (session.value != null) tutorial.notifyPlaygroundLessonProgressed(session.value.identity)
}

const { fn: handleRestart } = useMessageHandle(
  async () => {
    const current = session.value
    if (current != null) await tutorial.startLesson(current.identity)
  },
  { en: 'Failed to restart lesson', zh: '重新开始这节课失败' }
)

const { fn: returnToCourse } = useMessageHandle(() => tutorial.endCurrentLesson(), {
  en: 'You completed this lesson, but you couldn’t return to the course',
  zh: '这节课已完成，但无法返回课程'
})

const { fn: handleCompleted } = useMessageHandle(
  async ({ feedback }: PlaygroundLessonCompletion) => {
    const completed = session.value
    if (completed == null) return
    tutorial.notifyPlaygroundLessonCompleted(completed.identity)
    const nextLesson = getNextLesson(completed.course, completed.lesson)
    const action = await openCompletion(
      {
        lesson: completed.project,
        hasNextLesson: nextLesson != null,
        feedback,
        exitLabel: { en: 'Back to course', zh: '返回课程' }
      },
      { signal: completed.project.getSignal() }
    )
    if (completed.project.isDisposed) return
    if (action === 'retry') await tutorial.startLesson(completed.identity)
    if (action === 'next' && nextLesson != null) await tutorial.startLesson(nextLesson)
    if (action === 'exit') await returnToCourse()
  },
  { en: 'You completed this lesson, but the next action failed', zh: '这节课已完成，但后续操作失败了' }
)
</script>

<template>
  <LessonPlayground
    :project-query-ret="projectQueryRet"
    :router="inPlaygroundRouter"
    @lesson-progressed="handleProgressed"
    @lesson-completed="handleCompleted"
    @lesson-restart="handleRestart"
  />
</template>
