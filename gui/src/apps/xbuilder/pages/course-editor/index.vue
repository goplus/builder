<script setup lang="ts">
/**
 * Loads the course and series named by the route and renders `CourseEditor` for them. The page owns the loaded
 * project and disposes it when the course changes or the page unmounts.
 */
import { nextTick, onUnmounted, shallowRef, watch } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import { useScopedRouterWithPathParam } from '@/utils/route'
import { Cancelled, DefaultException } from '@/utils/exception'
import { useQuery } from '@/utils/query'
import { usePageTitle } from '@/utils/utils'
import { getCourse, type PlaygroundCourse } from '@/apis/course'
import { getCourseSeries, type CourseSeries } from '@/apis/course-series'
import { useSignedIn } from '@/stores/user'
import type { Files } from '@/models/common/file'
import { TutorialProject } from '@/models/tutorial/project'
import { UIDetailedLoading, UIError } from '@/components/ui'
import CourseEditor from '@/components/course-editor/CourseEditor.vue'
import { getCourseDuplicationDemo } from '@/components/course/management/duplication-demo'

const props = defineProps<{
  courseSeriesIdInput: string
  courseIdInput: string
  inEditorPath: string | string[]
}>()

const signedIn = useSignedIn()
const inEditorRouter = useScopedRouterWithPathParam('inEditorPath', () => props.inEditorPath)
const editor = shallowRef<InstanceType<typeof CourseEditor> | null>(null)

onBeforeRouteLeave(() => editor.value?.confirmDiscardingUnsavedChanges() ?? true)
onBeforeRouteUpdate((to, from) => {
  if (
    to.params.courseIdInput === from.params.courseIdInput &&
    to.params.courseSeriesIdInput === from.params.courseSeriesIdInput
  )
    return true
  return editor.value?.confirmDiscardingUnsavedChanges() ?? true
})

type EditingSession = {
  course: PlaygroundCourse
  series: CourseSeries
  project: TutorialProject
  saveLocally: ((files: Files) => PlaygroundCourse) | null
}

/** The session on screen, or `null` while loading, after a failure, or while switching courses. */
const session = shallowRef<EditingSession | null>(null)

usePageTitle(() => {
  const title = session.value?.course.title
  const page =
    inEditorRouter.currentPath.value[0] === 'preview'
      ? { en: 'Course preview', zh: '课程预览' }
      : { en: 'Course editor', zh: '课程编辑器' }
  return title == null ? page : [{ en: title, zh: title }, page]
})

const entryQueryRet = useQuery({
  queryKey: () => [props.courseSeriesIdInput, props.courseIdInput],
  queryFn: async (ctx) => {
    const courseIdInput = props.courseIdInput
    const courseSeriesIdInput = props.courseSeriesIdInput
    ctx.reporter.startAutoReport(1000, { signal: ctx.signal })

    const user = await signedIn.getUser({ signal: ctx.signal })
    if (user?.capabilities.canManageCourses !== true) {
      throw new DefaultException({ en: 'You are not allowed to edit courses', zh: '你没有编辑课程的权限' })
    }

    const demo = signedIn.username == null ? null : getCourseDuplicationDemo(signedIn.username, courseSeriesIdInput)
    const [course, series] =
      demo != null
        ? [demo.data.value.courses.find((course) => course.id === courseIdInput), demo.data.value.series]
        : await Promise.all([getCourse(courseIdInput, ctx.signal), getCourseSeries(courseSeriesIdInput, ctx.signal)])
    if (course == null) throw new Error('Course not found')
    if (course.kind !== 'playground') {
      throw new DefaultException({
        en: 'Only Playground Courses are edited here; Guided Courses are edited from course management',
        zh: '这里只编辑目标式课程；引导式课程请在课程管理中编辑'
      })
    }
    if (!series.courseIDs.includes(course.id)) {
      throw new DefaultException({
        en: `Course "${course.title}" is not in series "${series.title}"`,
        zh: `课程"${course.title}"不属于系列"${series.title}"`
      })
    }

    // `TutorialProject.load` takes no signal, so check for an abort afterwards. `useQuery` discards a superseded
    // result, so the project must be disposed here.
    const localFiles = demo?.getFiles(course.id) ?? null
    let project: TutorialProject
    if (localFiles != null) {
      project = new TutorialProject()
      try {
        await project.load({ metadata: course, files: localFiles })
      } catch (error) {
        project.dispose()
        throw error
      }
    } else project = await TutorialProject.load(course)
    if (ctx.signal.aborted) {
      project.dispose()
      throw new Cancelled('superseded')
    }
    ctx.reporter.report(1)
    return {
      course,
      series,
      project,
      saveLocally: demo == null ? null : (files: Files) => demo.saveFiles(course.id, files) as PlaygroundCourse
    }
  },
  failureSummaryMessage: {
    en: 'Failed to load course',
    zh: '加载课程失败'
  }
})

async function disposeSession() {
  // Clear synchronously so that a concurrent call cannot dispose the same project twice.
  const current = session.value
  session.value = null
  // Let `CourseEditor` unmount first: the editor state inside it references the project until then.
  await nextTick()
  current?.project.dispose()
}

watch(entryQueryRet.data, async (next) => {
  // End the old session first so that at most one `CourseEditor` is mounted.
  await disposeSession()
  session.value = next
})

// `useQuery` keeps the previous data while re-fetching or after a failure. When the route switches to
// another course, the previous session must not stay on screen: end it as soon as a new load starts or fails.
watch([entryQueryRet.isLoading, entryQueryRet.error], ([isLoading, error]) => {
  if (isLoading || error != null) void disposeSession()
})

onUnmounted(() => void disposeSession())

/** Takes the saved course record so that the metadata on screen matches the backend's. */
function handleSaved(course: PlaygroundCourse) {
  // The save may complete after the session has ended (page left, course switched).
  const current = session.value
  if (current == null) return
  session.value = { ...current, course }
}
</script>

<template>
  <!-- Keyed by course id: switching courses remounts it with fresh state, while `handleSaved` updates it in place. -->
  <CourseEditor
    v-if="session != null"
    ref="editor"
    :key="session.course.id"
    :course="session.course"
    :series="session.series"
    :project="session.project"
    :router="inEditorRouter"
    :save-locally="session.saveLocally"
    @saved="handleSaved"
  />
  <section v-else class="h-full w-full flex items-center justify-center">
    <UIDetailedLoading v-if="entryQueryRet.isLoading.value" :percentage="entryQueryRet.progress.value.percentage">
      <span>{{ $t({ zh: '加载课程中...', en: 'Loading course...' }) }}</span>
    </UIDetailedLoading>
    <UIError v-else-if="entryQueryRet.error.value != null" :retry="entryQueryRet.refetch">
      {{ $t(entryQueryRet.error.value.userMessage) }}
    </UIError>
    <!-- Briefly empty while a finished load is handed over to the new session. -->
  </section>
</template>
