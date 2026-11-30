<script setup lang="ts">
import { DefaultException } from '@/utils/exception'
import { useQuery } from '@/utils/query'
import { useScopedRouterWithPathParam } from '@/utils/route'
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
const router = useScopedRouterWithPathParam('inEditorPath', () => props.inEditorPath)

usePageTitle(() => {
  const title = props.cloudData.metadata.displayName
  const page =
    router.currentPath.value[0] === 'preview'
      ? { en: 'Course preview', zh: '课程预览' }
      : { en: 'Course editor', zh: '课程编辑器' }
  return [{ en: title, zh: title }, page]
})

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
</script>

<template>
  <CourseProjectEditor v-if="project != null" :project="project" :router="router" />
  <section v-else class="flex min-h-full items-center justify-center">
    <UIDetailedLoading v-if="isLoading" :percentage="progress.percentage">
      {{ $t({ en: 'Loading course...', zh: '加载课程中...' }) }}
    </UIDetailedLoading>
    <UIError v-else-if="error != null" :retry="refetch">{{ $t(error.userMessage) }}</UIError>
  </section>
</template>
