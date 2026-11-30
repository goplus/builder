<script lang="ts" setup>
import { computed, onBeforeUnmount, onMounted, useTemplateRef } from 'vue'
import { isNavigationFailure, useRouter } from 'vue-router'

import { getProjectEditorRoute, getCourseManagementRoute, getCourseSeriesPageRoute } from '@/apps/xbuilder/router'
import type { CourseSeriesProject } from '@/apis/course-series'
import { getCleanupSignal } from '@/utils/disposable'
import { Cancelled, useMessageHandle } from '@/utils/exception'
import { useI18n, type LocaleMessage } from '@/utils/i18n'
import { untilNotNull } from '@/utils/utils'
import { useSeries } from '@/stores/course-series'
import { EditingMode } from '@/components/editor/editing'
import { useEditorCtxRef } from '@/components/editor/EditorContextProvider.vue'
import { UIButton, UIError, UILoading, useConfirmDialogWithResult } from '@/components/ui'
import { useDropdown } from '@/components/ui/UIDropdown.vue'
import { useTutorial } from './tutorial'
import TutorialStatusCourseRow from './TutorialStatusCourseRow.vue'
import { getSeriesUnits, getUnitHeading } from './units'

const props = withDefaults(
  defineProps<{
    /** The course the author is editing; when omitted, use the current learning session. */
    editingCourse?: { id: string; seriesID: string } | null
  }>(),
  { editingCourse: null }
)

const router = useRouter()
const tutorial = useTutorial()
const dropdown = useDropdown()
const editorCtxRef = useEditorCtxRef()
const confirm = useConfirmDialogWithResult()
const { t } = useI18n()
const activeCourse = computed(() => props.editingCourse ?? tutorial.currentCourse)
const activeCourseState = computed(() => (props.editingCourse != null ? null : tutorial.currentCourse?.state ?? null))
const seriesQuery = useSeries(() => activeCourse.value?.seriesID ?? null)
const courseSeries = seriesQuery.data

const standaloneCourse = computed(() => {
  const current = tutorial.currentCourse
  return props.editingCourse == null && current?.seriesID === null ? current : null
})
const heading = computed(() => standaloneCourse.value?.displayName ?? courseSeries.value?.title)
const units = computed(() => (courseSeries.value == null ? [] : getSeriesUnits(courseSeries.value)))
const courseGroups = computed(() => {
  const coursesByID = new Map(
    (seriesQuery.data.value?.courses ?? []).map((course, index) => [course.id, { course, sequence: index + 1 }])
  )
  return units.value.map((unit) => ({
    title: unit.title,
    courses: unit.courseIDs.flatMap((id) => coursesByID.get(id) ?? [])
  }))
})
const courseRows = useTemplateRef<InstanceType<typeof TutorialStatusCourseRow>[]>('courseRows')
const signal = getCleanupSignal(onBeforeUnmount)

// The dropdown remounts the panel on each opening; wait for the course rows to render.
onMounted(async () => {
  try {
    const activeCourseID = activeCourse.value?.id
    if (activeCourseID == null || standaloneCourse.value != null) return
    const row = await untilNotNull(() => courseRows.value?.find((row) => row.courseID === activeCourseID), signal)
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
  if (tutorial.isCurrentCourseInInitialState()) return true
  const confirmed = await confirm({
    title: t(action),
    content: t(content)
  })
  if (confirmed && leavingPage) resetEditorDirtyBeforeLeaving()
  return confirmed
}

function resetEditorDirtyBeforeLeaving() {
  if (tutorial.currentCourse?.kind !== 'guided') return
  const editing = editorCtxRef.value?.state.editing
  // Edits to an effect-free project opened for a Guided Course are part of its learning state.
  // Once the learner confirms discarding that state, reset dirty to skip the editor's route-leave confirmation.
  if (editing?.mode === EditingMode.EffectFree) editing.resetDirty()
}

const { fn: handleExitCourse } = useMessageHandle(
  async () => {
    const currentCourse = tutorial.currentCourse
    if (currentCourse == null) return
    if (!(await confirmCourseAction({ en: 'Exit course', zh: '退出课程' }))) return
    dropdown?.setVisible(false)
    await tutorial.endCurrentCourse()
  },
  { en: 'Failed to exit course', zh: '退出课程失败' }
)

const { fn: handleReturnSeries } = useMessageHandle(
  async () => {
    if (props.editingCourse != null) {
      dropdown?.setVisible(false)
      await router.push(getCourseManagementRoute(props.editingCourse.seriesID))
      return
    }
    const currentCourse = tutorial.currentCourse
    if (currentCourse?.seriesID == null) return
    const confirmed = await confirmCourseAction(
      { en: 'Back to series courses', zh: '返回系列课程' },
      { leavingPage: true }
    )
    if (!confirmed) return
    const seriesRoute =
      currentCourse.preview == null
        ? getCourseSeriesPageRoute(currentCourse.seriesID, currentCourse.id)
        : getCourseManagementRoute(currentCourse.seriesID)
    dropdown?.setVisible(false)
    if (router.currentRoute.value.fullPath !== seriesRoute) {
      const failure = await router.push(seriesRoute)
      if (isNavigationFailure(failure)) return
    }
    await tutorial.endCurrentCourse()
  },
  { en: 'Failed to return to series courses', zh: '返回系列课程失败' }
)

const { fn: handleSelectCourse } = useMessageHandle(
  async (course: CourseSeriesProject) => {
    if (props.editingCourse != null) {
      if (course.id === props.editingCourse.id) return
      dropdown?.setVisible(false)
      // The Course Editor route guard handles unsaved work before changing the editing session.
      await router.push({
        path: getProjectEditorRoute(course.owner, course.name),
        query: { series: props.editingCourse.seriesID }
      })
      return
    }
    const currentCourse = tutorial.currentCourse
    if (currentCourse?.seriesID == null || course.id === currentCourse.id) return
    const confirmed = await confirmCourseAction(
      { en: `Start course ${course.displayName}`, zh: `开始课程 ${course.displayName}` },
      { leavingPage: true }
    )
    if (!confirmed) return
    dropdown?.setVisible(false)
    await tutorial.startCourse(course, currentCourse.seriesID, currentCourse.preview)
  },
  { en: 'Failed to open course', zh: '打开课程失败' }
)

const { fn: handleRestartCourse } = useMessageHandle(
  async () => {
    const currentCourse = tutorial.currentCourse
    if (currentCourse == null) return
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
    await tutorial.restartCurrentCourse()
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
        {{
          $t(
            tutorial.currentCourse?.preview == null
              ? { en: 'Exit course', zh: '退出课程' }
              : { en: 'End preview', zh: '结束预览' }
          )
        }}
      </UIButton>
    </header>

    <div class="mx-2 my-1 h-px flex-none bg-dividing-line-2"></div>

    <div v-if="standaloneCourse == null" class="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-1">
      <UILoading v-if="seriesQuery.isLoading.value" class="h-24" />
      <UIError v-else-if="seriesQuery.error.value != null" :retry="seriesQuery.refetch">
        {{ $t(seriesQuery.error.value.userMessage) }}
      </UIError>
      <template v-for="(group, index) in courseGroups" v-else :key="index">
        <h3 v-if="group.title != null" class="m-0 flex-none truncate px-1 py-2 text-base font-medium text-text">
          {{ $t(getUnitHeading(index, group.title)) }}
        </h3>
        <ul class="flex flex-none flex-col gap-2">
          <TutorialStatusCourseRow
            v-for="{ course, sequence } in group.courses"
            :key="course.id"
            ref="courseRows"
            :course="course"
            :sequence="sequence"
            :active="course.id === activeCourse?.id"
            :state="course.id === activeCourse?.id ? activeCourseState : null"
            :editing="editingCourse != null"
            @select="handleSelectCourse(course)"
            @restart="handleRestartCourse"
          />
        </ul>
      </template>
    </div>

    <footer class="flex-none p-2">
      <UIButton
        v-if="standaloneCourse != null"
        v-radar="{ name: 'restart-course-button', desc: 'Restart the current course' }"
        class="w-full"
        type="secondary"
        @click="handleRestartCourse"
      >
        {{ $t({ en: 'Restart course', zh: '重新开始课程' }) }}
      </UIButton>
      <button
        v-else
        v-radar="{
          name: 'back-to-series-courses-button',
          desc:
            editingCourse != null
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
