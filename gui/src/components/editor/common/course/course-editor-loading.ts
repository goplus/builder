import { watch } from 'vue'
import { useCourseChangesInSeries, useSeries } from '@/stores/course-series'
import { assertCourseInSeries } from '@/components/tutorials/series-navigation'
import { composeQuery, QueryMode, useQuery } from '@/utils/query'
import { useRouteQueryParamStr, useScopedRouterWithPathParam, type IScopedRouter } from '@/utils/route'
import { useNetwork } from '@/utils/network'
import { usePageTitle } from '@/utils/utils'
import type { Metadata, ProjectSerialized } from '@/models/project'
import { cloudHelpers } from '@/models/common/cloud'
import { Editing } from '@/components/editor/common/editing'
import { LocalProjectCache, useProjectRecovery } from '@/components/editor/common/project-recovery'
import { useSignedIn } from '@/stores/user'
import type { CourseProject } from './course-project-draft'

export type CourseEditorProps = {
  cloudData: ProjectSerialized<Metadata>
  inEditorPath: string | string[]
}

export function useCourseEditorLoading<T extends CourseProject>(
  props: CourseEditorProps,
  createProject: () => T,
  isPreview: (router: IScopedRouter) => boolean = () => false
) {
  const signedIn = useSignedIn()
  const { invalidateCourses } = useCourseChangesInSeries()
  const recovery = useProjectRecovery()
  const { isOnline } = useNetwork()
  const seriesID = useRouteQueryParamStr('series', '')
  const router = useScopedRouterWithPathParam('inEditorPath', () => props.inEditorPath)

  const projectQuery = useQuery({
    queryKey: () => [props.cloudData.metadata.id, signedIn.username],
    queryFn: async ({ reporter, signal }) => {
      const data = props.cloudData
      reporter.startAutoReport(1000, { signal })
      const project = createProject()
      project.disposeOnSignal(signal)
      const cache = new LocalProjectCache(`XBUILDER_COURSE_DRAFT/${data.metadata.id}`)
      const editing = new Editing(project, cloudHelpers, cache, isOnline, signedIn)
      editing.disposeOnSignal(signal)
      if (signedIn.username === data.metadata.owner) {
        await editing.loadProject(data, recovery, reporter, signal)
      } else {
        await project.load(data, signal)
        reporter.report(1)
      }
      editing.startEditing()
      return { project, editing }
    },
    failureSummaryMessage: { en: 'Failed to open course editor', zh: '打开课程编辑器失败' }
  })

  watch(
    projectQuery.data,
    (session, _, onCleanup) => {
      if (session != null)
        onCleanup(
          watch(
            () => session.project.revision,
            () => invalidateCourses()
          )
        )
    },
    { flush: 'sync' }
  )

  usePageTitle(() => {
    const title = projectQuery.data.value?.project.metadata.displayName ?? props.cloudData.metadata.displayName
    const page = isPreview(router)
      ? { en: 'Course preview', zh: '课程预览' }
      : { en: 'Course editor', zh: '课程编辑器' }
    return [{ en: title, zh: title }, page]
  })

  const seriesSnapshot = useSeries(() => seriesID.value || null, { mode: QueryMode.Snapshot })
  const series = useQuery({
    queryKey: () => [props.cloudData.metadata.id, seriesID.value, signedIn.username],
    queryFn: async (ctx) => {
      const series = await composeQuery(ctx, seriesSnapshot)
      ctx.signal.throwIfAborted()
      assertCourseInSeries(series, props.cloudData.metadata)
      return series
    },
    failureSummaryMessage: { en: 'Failed to open course series', zh: '打开课程系列失败' }
  })

  return { projectQuery, seriesQuery: series, router }
}
