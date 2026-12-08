<script lang="ts" setup>
import { computed, onBeforeUnmount, onMounted, useTemplateRef } from 'vue'
import { isNavigationFailure, useRouter } from 'vue-router'

import { getCleanupSignal } from '@/utils/disposable'
import { Cancelled, useMessageHandle } from '@/utils/exception'
import { useI18n, type LocaleMessage } from '@/utils/i18n'
import { untilNotNull } from '@/utils/utils'
import { stringifyProjectFullName, type ProjectData } from '@/apis/project'
import { useSeriesWithCourses } from '@/stores/course-series'
import { EditingMode } from '@/components/editor/common/editing'
import { useEditorCtxRef } from '@/components/editor/game/EditorContextProvider.vue'
import { UIButton, UIError, UILoading, useConfirmDialogWithResult } from '@/components/ui'
import { useDropdown } from '@/components/ui/UIDropdown.vue'
import { getLessonEditorRoute, getCourseManagementRoute, getTutorialCoursePageRoute } from '@/apps/xbuilder/router'
import { useTutorial, type LessonIdentifier } from './tutorial'
import TutorialStatusCourseRow from './TutorialStatusCourseRow.vue'
import { getUnitHeading, resolveSeriesUnits } from './units'

const props = withDefaults(
  defineProps<{
    /** The course the author is editing; when omitted, use the current learning session. */
    editingCourse?: (LessonIdentifier & { canManageSeries?: boolean }) | null
  }>(),
  { editingCourse: null }
)

const router = useRouter()
const tutorial = useTutorial()
const dropdown = useDropdown()
const editorCtxRef = useEditorCtxRef()
const confirm = useConfirmDialogWithResult()
const { t } = useI18n()
const activeCourse = computed(() => props.editingCourse ?? tutorial.currentLesson)
const activeCourseFullName = computed(() =>
  activeCourse.value == null ? null : stringifyProjectFullName(activeCourse.value.owner, activeCourse.value.name)
)
const activeCourseState = computed(() => (props.editingCourse != null ? null : tutorial.currentLesson?.state ?? null))
const seriesWithCoursesQuery = useSeriesWithCourses(() => activeCourse.value?.courseID ?? null)
const courseSeries = computed(() => seriesWithCoursesQuery.data.value?.series ?? null)
const heading = computed(() => courseSeries.value?.title)
const courseGroups = computed(() => {
  const data = seriesWithCoursesQuery.data.value
  return data?.series == null ? [] : resolveSeriesUnits(data.series, data.courses)
})
const courseRows = useTemplateRef<InstanceType<typeof TutorialStatusCourseRow>[]>('courseRows')
const signal = getCleanupSignal(onBeforeUnmount)

// The dropdown remounts the panel on each opening; wait for the course rows to render.
onMounted(async () => {
  try {
    const fullName = activeCourseFullName.value
    if (fullName == null) return
    const row = await untilNotNull(() => courseRows.value?.find((row) => row.courseFullName === fullName), signal)
    if (!signal.aborted) row.scrollIntoView()
  } catch (error) {
    if (!(error instanceof Cancelled)) throw error
  }
})

async function confirmCourseAction(
  action: LocaleMessage,
  {
    content = {
      en: 'The current course learning state will be discarded. Continue?',
      zh: '当前课程的学习状态将被丢弃，确认继续吗？'
    },
    leavingPage = false
  }: { content?: LocaleMessage; leavingPage?: boolean } = {}
) {
  // Without this confirmation, the editor still asks before leaving its effect-free edits.
  if (tutorial.isCurrentLessonInInitialState()) return true
  const confirmed = await confirm({
    title: t(action),
    content: t(content)
  })
  if (confirmed && leavingPage) resetEditorDirtyBeforeLeaving()
  return confirmed
}

function resetEditorDirtyBeforeLeaving() {
  if (tutorial.currentLesson?.kind !== 'guided') return
  const editing = editorCtxRef.value?.state.editing
  // Edits to an effect-free project opened for a Guided Course are part of its learning state.
  // Once the learner confirms discarding that state, reset dirty to skip the editor's route-leave confirmation.
  if (editing?.mode === EditingMode.EffectFree) editing.resetDirty()
}

const { fn: handleExitCourse } = useMessageHandle(
  async () => {
    const currentLesson = tutorial.currentLesson
    if (currentLesson == null) return
    if (!(await confirmCourseAction({ en: 'Exit course', zh: '退出课程' }))) return
    dropdown?.setVisible(false)
    await tutorial.endCurrentLesson()
  },
  { en: 'Failed to exit course', zh: '退出课程失败' }
)

const { fn: handleReturnSeries } = useMessageHandle(
  async () => {
    if (props.editingCourse != null) {
      dropdown?.setVisible(false)
      const { courseID, canManageSeries } = props.editingCourse
      await router.push(
        canManageSeries === false ? getTutorialCoursePageRoute(courseID) : getCourseManagementRoute(courseID)
      )
      return
    }
    const currentLesson = tutorial.currentLesson
    if (currentLesson == null) return
    const confirmed = await confirmCourseAction(
      { en: 'Back to series courses', zh: '返回系列课程' },
      { leavingPage: true }
    )
    if (!confirmed) return
    const seriesRoute = getTutorialCoursePageRoute(currentLesson.courseID, currentLesson)
    dropdown?.setVisible(false)
    if (router.currentRoute.value.fullPath !== seriesRoute) {
      const failure = await router.push(seriesRoute)
      if (isNavigationFailure(failure)) return
    }
    await tutorial.endCurrentLesson()
  },
  { en: 'Failed to return to series courses', zh: '返回系列课程失败' }
)

const { fn: handleSelectCourse } = useMessageHandle(
  async (course: ProjectData) => {
    if (stringifyProjectFullName(course.owner, course.name) === activeCourseFullName.value) return
    if (props.editingCourse != null) {
      dropdown?.setVisible(false)
      // The Course Editor route guard handles unsaved work before changing the editing session.
      await router.push(
        getLessonEditorRoute({ owner: course.owner, name: course.name, courseID: props.editingCourse.courseID })
      )
      return
    }
    const currentLesson = tutorial.currentLesson
    if (currentLesson == null) return
    const confirmed = await confirmCourseAction(
      { en: `Start course ${course.displayName}`, zh: `开始课程 ${course.displayName}` },
      { leavingPage: true }
    )
    if (!confirmed) return
    dropdown?.setVisible(false)
    await tutorial.startLesson({ owner: course.owner, name: course.name, courseID: currentLesson.courseID })
  },
  { en: 'Failed to open course', zh: '打开课程失败' }
)

const { fn: handleRestartCourse } = useMessageHandle(
  async () => {
    const currentLesson = tutorial.currentLesson
    if (currentLesson == null) return
    const confirmed = await confirmCourseAction(
      { en: 'Restart course', zh: '重新开始课程' },
      {
        content: {
          en: 'The current course learning state will be reset. Continue?',
          zh: '当前课程的学习状态将被重置，确认继续吗？'
        },
        leavingPage: true
      }
    )
    if (!confirmed) return
    dropdown?.setVisible(false)
    await tutorial.startLesson(currentLesson)
  },
  { en: 'Failed to restart course', zh: '重新开始课程失败' }
)
</script>

<template>
  <div class="flex max-h-[70vh] w-100 max-w-[calc(100vw-2rem)] flex-col p-2">
    <header class="flex flex-none items-center justify-between py-1 pl-2 pr-1">
      <span
        class="min-w-0 truncate pr-2 text-base font-medium text-text"
        :class="{ 'max-w-60': editingCourse != null }"
        :title="heading"
      >
        {{ heading }}
      </span>
      <UIButton
        v-if="editingCourse == null"
        v-radar="{ name: 'exit-course-button', desc: 'Click to exit the current course' }"
        class="flex-none"
        type="secondary"
        size="small"
        @click="handleExitCourse"
      >
        {{ $t({ en: 'Exit course', zh: '退出课程' }) }}
      </UIButton>
    </header>

    <div class="mx-2 my-1 h-px flex-none bg-dividing-line-2"></div>

    <div class="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-1">
      <UILoading v-if="seriesWithCoursesQuery.isLoading.value" class="h-24" />
      <UIError v-else-if="seriesWithCoursesQuery.error.value != null" :retry="seriesWithCoursesQuery.refetch">
        {{ $t(seriesWithCoursesQuery.error.value.userMessage) }}
      </UIError>
      <template v-for="(group, index) in courseGroups" v-else :key="index">
        <h3 v-if="group.title != null" class="m-0 flex-none truncate px-1 py-2 text-base font-medium text-text">
          {{ $t(getUnitHeading(index, group.title)) }}
        </h3>
        <ul class="flex flex-none flex-col gap-2">
          <TutorialStatusCourseRow
            v-for="{ course, fullName, sequence } in group.courses"
            :key="fullName"
            ref="courseRows"
            :course="course"
            :sequence="sequence"
            :active="fullName === activeCourseFullName"
            :state="fullName === activeCourseFullName ? activeCourseState : null"
            :editing="editingCourse != null"
            @select="handleSelectCourse(course)"
            @restart="handleRestartCourse"
          />
        </ul>
      </template>
    </div>

    <footer class="flex-none p-2">
      <button
        v-radar="{
          name: 'back-to-series-courses-button',
          desc:
            editingCourse != null && editingCourse.canManageSeries !== false
              ? 'Click to return to the series in course management'
              : 'Click to leave the course and open its series page'
        }"
        type="button"
        class="h-[34px] w-full cursor-pointer rounded-md border border-dividing-line-2 bg-grey-100 text-base text-text transition-colors hover:bg-grey-200"
        @click="handleReturnSeries"
      >
        {{ $t({ en: 'Back to series courses', zh: '返回系列课程' }) }}
      </button>
    </footer>
  </div>
</template>
