<script setup lang="ts">
import { isNavigationFailure, useRouter } from 'vue-router'
import { Cancelled, DefaultException } from '@/utils/exception'
import { useQuery } from '@/utils/query'
import { usePageTitle } from '@/utils/utils'
import { ProjectType } from '@/apis/project'
import { loadCourseForLearning } from '@/components/tutorials/series-navigation'
import { GuidedCourseProject } from '@/models/guided-course/project'
import { useSignedIn } from '@/stores/user'
import { useGuidedTutorial } from '@/components/tutorials/guided/guided-tutorial'
import { getProjectPlaygroundRoute } from '@/apps/xbuilder/router'
import CourseStartView from './CourseStartView.vue'

const props = defineProps<{ ownerInput: string; nameInput: string; seriesID: string | null }>()
const router = useRouter()
const signedIn = useSignedIn()
const guidedTutorial = useGuidedTutorial()
usePageTitle(() => ({ en: 'Course', zh: '课程' }))

const query = useQuery({
  queryKey: () => [props.ownerInput, props.nameInput, props.seriesID],
  queryFn: async ({ signal }) => {
    if (!signedIn.isSignedIn) {
      await signedIn.signIn()
      throw new Cancelled('redirected to sign in')
    }

    const { course, series } = await loadCourseForLearning(props.ownerInput, props.nameInput, props.seriesID, signal)
    const { metadata } = course
    if (metadata.type === ProjectType.PlaygroundCourse) {
      const failure = await router.replace(getProjectPlaygroundRoute(metadata.owner, metadata.name, series?.id))
      if (isNavigationFailure(failure)) throw failure
      return
    }
    if (metadata.type !== ProjectType.GuidedCourse) {
      throw new DefaultException({ en: 'This project is not a course.', zh: '此项目不是课程。' })
    }
    const project = new GuidedCourseProject()
    project.disposeOnSignal(signal)
    await project.load(course, signal)
    signal.throwIfAborted()
    await guidedTutorial.enterCourseProject(metadata, project, series?.id)
  },
  failureSummaryMessage: { en: 'Failed to start course', zh: '启动课程失败' }
})
</script>

<template>
  <CourseStartView :query="query" />
</template>
