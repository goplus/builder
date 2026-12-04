<script setup lang="ts">
import { Cancelled } from '@/utils/exception'
import { composeQuery, useQuery, QueryMode } from '@/utils/query'
import { usePageTitle } from '@/utils/utils'
import { useCourse } from '@/stores/course'
import { useSeries } from '@/stores/course-series'
import { useSignedIn } from '@/stores/user'
import { useTutorial } from '@/components/tutorials/tutorial'
import CourseStartView from './CourseStartView.vue'

const props = defineProps<{
  courseSeriesIdInput: string
  courseIdInput: string
}>()

const tutorial = useTutorial()
const signedIn = useSignedIn()
const courseQueryRet = useCourse(() => props.courseIdInput, { mode: QueryMode.Snapshot })
const seriesQueryRet = useSeries(() => props.courseSeriesIdInput, { mode: QueryMode.Snapshot })

usePageTitle(() => {
  const title = courseQueryRet.data.value?.title
  const page = { en: 'Course', zh: '课程' }
  return title == null ? page : [{ en: title, zh: title }, page]
})

const allQueryRet = useQuery({
  queryFn: async (ctx) => {
    const [course, series] = await Promise.all([composeQuery(ctx, courseQueryRet), composeQuery(ctx, seriesQueryRet)])
    ctx.signal.throwIfAborted()
    if (!signedIn.isSignedIn) {
      await signedIn.signIn()
      throw new Cancelled('redirected to sign in')
    }
    await tutorial.enterCourse(course, series)
  },
  failureSummaryMessage: { en: 'Failed to start course', zh: '启动课程失败' }
})
</script>

<template>
  <CourseStartView :query="allQueryRet" />
</template>
