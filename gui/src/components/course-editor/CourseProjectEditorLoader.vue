<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { getCourseSeriesWithCourses } from '@/stores/course-series'
import { assertCourseInSeries } from '@/components/tutorials/series-navigation'
import { DefaultException } from '@/utils/exception'
import { useQuery } from '@/utils/query'
import { getStringParam, useScopedRouterWithPathParam } from '@/utils/route'
import { usePageTitle } from '@/utils/utils'
import { ProjectType } from '@/apis/project'
import type { Metadata, ProjectSerialized } from '@/models/project'
import { GuidedCourseProject } from '@/models/guided-course/project'
import { PlaygroundCourseProject } from '@/models/playground-course/project'
import { useSignedIn } from '@/stores/user'
import { UIDetailedLoading, UIError } from '@/components/ui'
import CourseProjectEditor from '@/components/course-editor/CourseProjectEditor.vue'

defineOptions({ inheritAttrs: false })

const props = defineProps<{
  cloudData: ProjectSerialized<Metadata>
  inEditorPath: string | string[]
}>()
const signedIn = useSignedIn()
const appRouter = useRouter()
const seriesID = computed(() => getStringParam(appRouter, 'series') || null)
const router = useScopedRouterWithPathParam('inEditorPath', () => props.inEditorPath)

const {
  data: project,
  isLoading,
  error,
  progress,
  refetch
} = useQuery({
  queryKey: () => [props.cloudData.metadata.id, signedIn.username],
  queryFn: async ({ reporter, signal }) => {
    const data = props.cloudData
    reporter.startAutoReport(1000, { signal })
    const author = await signedIn.getUser({ signal })
    if (author?.username !== data.metadata.owner) {
      throw new DefaultException({
        en: 'Only the project owner can edit this course',
        zh: '只有项目作者可以编辑此课程'
      })
    }
    const project =
      data.metadata.type === ProjectType.GuidedCourse ? new GuidedCourseProject() : new PlaygroundCourseProject()
    project.disposeOnSignal(signal)
    await project.load(data, signal)
    reporter.report(1)
    return project
  },
  failureSummaryMessage: { en: 'Failed to open course editor', zh: '打开课程编辑器失败' }
})

usePageTitle(() => {
  const title = project.value?.metadata.displayName ?? props.cloudData.metadata.displayName
  const page =
    router.currentPath.value[0] === 'preview'
      ? { en: 'Course preview', zh: '课程预览' }
      : { en: 'Course editor', zh: '课程编辑器' }
  return [{ en: title, zh: title }, page]
})

const series = useQuery({
  queryKey: () => [props.cloudData.metadata.id, seriesID.value, signedIn.username],
  queryFn: async ({ signal }) => {
    const id = seriesID.value
    if (id == null) return null
    const detail = await getCourseSeriesWithCourses(id, signal)
    assertCourseInSeries(detail, props.cloudData.metadata)
    return detail
  },
  failureSummaryMessage: { en: 'Failed to open course series', zh: '打开课程系列失败' }
})
</script>

<template>
  <CourseProjectEditor
    v-if="project != null && !series.isLoading.value && series.error.value == null"
    :key="project.metadata.id"
    :project="project"
    :series="series.data.value"
    :router="router"
  />
  <section v-else class="flex min-h-full items-center justify-center">
    <UIDetailedLoading v-if="isLoading || series.isLoading.value" :percentage="progress.percentage">
      {{ $t({ en: 'Loading course...', zh: '加载课程中...' }) }}
    </UIDetailedLoading>
    <UIError v-else-if="series.error.value != null" :retry="series.refetch">{{
      $t(series.error.value.userMessage)
    }}</UIError>
    <UIError v-else-if="error != null" :retry="refetch">{{ $t(error.userMessage) }}</UIError>
  </section>
</template>
