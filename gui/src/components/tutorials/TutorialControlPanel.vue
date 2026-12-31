<script lang="ts" setup>
import { computed, onBeforeUnmount, onMounted, useTemplateRef } from 'vue'
import { isNavigationFailure, useRouter } from 'vue-router'

import { getCleanupSignal } from '@/utils/disposable'
import { Cancelled, useMessageHandle } from '@/utils/exception'
import { useI18n, type LocaleMessage } from '@/utils/i18n'
import { untilNotNull } from '@/utils/utils'
import { stringifyProjectFullName, type ProjectRecordData } from '@/apis/project'
import { useCourseWithLessons } from '@/stores/course'
import { UIButton, UIError, UILoading, useConfirmDialogWithResult } from '@/components/ui'
import { useDropdown } from '@/components/ui/UIDropdown.vue'
import { useOptionalEditorState } from '@/components/editor/common/EditorStateProvider.vue'
import { EditingMode } from '@/components/editor/common/editing'
import { getLessonEditorRoute, getCourseManagementRoute, getCoursePageRoute } from '@/apps/xbuilder/router'

import { useTutorial, type LessonIdentifier } from './tutorial'
import TutorialStatusLessonRow from './TutorialStatusLessonRow.vue'
import { getUnitHeading, resolveCourseUnits } from './units'

const props = withDefaults(
  defineProps<{
    /** The lesson the author is editing; when omitted, use the current learning session. */
    editingLesson?: (LessonIdentifier & { canManageCourse?: boolean }) | null
  }>(),
  { editingLesson: null }
)

const router = useRouter()
const tutorial = useTutorial()
const dropdown = useDropdown()
const editorState = useOptionalEditorState()
const confirm = useConfirmDialogWithResult()
const { t } = useI18n()
const activeLesson = computed(() => props.editingLesson ?? tutorial.currentLesson)
const activeLessonFullName = computed(() =>
  activeLesson.value == null ? null : stringifyProjectFullName(activeLesson.value.owner, activeLesson.value.name)
)
const activeLessonState = computed(() => (props.editingLesson != null ? null : tutorial.currentLesson?.state ?? null))
const courseWithLessonsQuery = useCourseWithLessons(() => activeLesson.value?.courseID ?? null)
const course = computed(() => courseWithLessonsQuery.data.value?.course ?? null)
const heading = computed(() => course.value?.title)
const courseGroups = computed(() => {
  const data = courseWithLessonsQuery.data.value
  return data?.course == null ? [] : resolveCourseUnits(data.course, data.lessons)
})
const lessonRows = useTemplateRef<InstanceType<typeof TutorialStatusLessonRow>[]>('lessonRows')
const signal = getCleanupSignal(onBeforeUnmount)

// The dropdown remounts the panel on each opening; wait for the lesson rows to render.
onMounted(async () => {
  try {
    const fullName = activeLessonFullName.value
    if (fullName == null) return
    const row = await untilNotNull(() => lessonRows.value?.find((row) => row.lessonFullName === fullName), signal)
    if (!signal.aborted) row.scrollIntoView()
  } catch (error) {
    if (!(error instanceof Cancelled)) throw error
  }
})

async function confirmLessonAction(
  action: LocaleMessage,
  {
    content = {
      en: 'The current lesson learning state will be discarded. Continue?',
      zh: '这节课的学习状态将被丢弃，确认继续吗？'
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
  const editing = editorState?.editing
  // Edits to an effect-free project opened for a Guided lesson are part of its learning state.
  // Once the learner confirms discarding that state, reset dirty to skip the editor's route-leave confirmation.
  if (editing?.mode === EditingMode.EffectFree) editing.resetDirty()
}

const { fn: handleExitLesson } = useMessageHandle(
  async () => {
    const currentLesson = tutorial.currentLesson
    if (currentLesson == null) return
    if (!(await confirmLessonAction({ en: 'Exit lesson', zh: '退出这节课' }))) return
    dropdown?.setVisible(false)
    await tutorial.endCurrentLesson()
  },
  { en: 'Failed to exit lesson', zh: '退出这节课失败' }
)

const { fn: handleReturnToCourse } = useMessageHandle(
  async () => {
    if (props.editingLesson != null) {
      dropdown?.setVisible(false)
      const { courseID, canManageCourse } = props.editingLesson
      await router.push(canManageCourse === false ? getCoursePageRoute(courseID) : getCourseManagementRoute(courseID))
      return
    }
    const currentLesson = tutorial.currentLesson
    if (currentLesson == null) return
    const confirmed = await confirmLessonAction({ en: 'Back to course', zh: '返回课程' }, { leavingPage: true })
    if (!confirmed) return
    const courseRoute = getCoursePageRoute(currentLesson.courseID, currentLesson)
    dropdown?.setVisible(false)
    if (router.currentRoute.value.fullPath !== courseRoute) {
      const failure = await router.push(courseRoute)
      if (isNavigationFailure(failure)) return
    }
    await tutorial.endCurrentLesson()
  },
  { en: 'Failed to return to the course', zh: '返回课程失败' }
)

const { fn: handleSelectLesson } = useMessageHandle(
  async (lesson: ProjectRecordData) => {
    if (stringifyProjectFullName(lesson.owner, lesson.name) === activeLessonFullName.value) return
    if (props.editingLesson != null) {
      dropdown?.setVisible(false)
      // The Lesson Editor route guard handles unsaved work before changing the editing session.
      await router.push(
        getLessonEditorRoute({ owner: lesson.owner, name: lesson.name, courseID: props.editingLesson.courseID })
      )
      return
    }
    const currentLesson = tutorial.currentLesson
    if (currentLesson == null) return
    const confirmed = await confirmLessonAction(
      { en: `Switch to "${lesson.displayName}"?`, zh: `切换到“${lesson.displayName}”？` },
      { leavingPage: true }
    )
    if (!confirmed) return
    dropdown?.setVisible(false)
    await tutorial.startLesson({ owner: lesson.owner, name: lesson.name, courseID: currentLesson.courseID })
  },
  { en: 'Failed to open lesson', zh: '打开这节课失败' }
)

const { fn: handleRestartLesson } = useMessageHandle(
  async () => {
    const currentLesson = tutorial.currentLesson
    if (currentLesson == null) return
    const confirmed = await confirmLessonAction(
      { en: 'Restart lesson', zh: '重新开始这节课' },
      {
        content: {
          en: 'The current lesson learning state will be reset. Continue?',
          zh: '这节课的学习状态将被重置，确认继续吗？'
        },
        leavingPage: true
      }
    )
    if (!confirmed) return
    dropdown?.setVisible(false)
    await tutorial.startLesson(currentLesson)
  },
  { en: 'Failed to restart lesson', zh: '重新开始这节课失败' }
)
</script>

<template>
  <div class="flex max-h-[70vh] w-100 max-w-[calc(100vw-2rem)] flex-col p-2">
    <header class="flex flex-none items-center justify-between py-1 pl-2 pr-1">
      <span
        class="min-w-0 truncate pr-2 text-base font-medium text-text"
        :class="{ 'max-w-60': editingLesson != null }"
        :title="heading"
      >
        {{ heading }}
      </span>
      <UIButton
        v-if="editingLesson == null"
        v-radar="{ name: 'exit-lesson-button', desc: 'Click to exit the current lesson' }"
        class="flex-none"
        type="secondary"
        size="small"
        @click="handleExitLesson"
      >
        {{ $t({ en: 'Exit lesson', zh: '退出这节课' }) }}
      </UIButton>
    </header>

    <div class="mx-2 my-1 h-px flex-none bg-dividing-line-2"></div>

    <div class="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-1">
      <UILoading v-if="courseWithLessonsQuery.isLoading.value" class="h-24" />
      <UIError v-else-if="courseWithLessonsQuery.error.value != null" :retry="courseWithLessonsQuery.refetch">
        {{ $t(courseWithLessonsQuery.error.value.userMessage) }}
      </UIError>
      <template v-for="(group, index) in courseGroups" v-else :key="index">
        <h3 v-if="group.title != null" class="m-0 flex-none truncate px-1 py-2 text-base font-medium text-text">
          {{ $t(getUnitHeading(index, group.title)) }}
        </h3>
        <ul class="flex flex-none flex-col gap-2">
          <TutorialStatusLessonRow
            v-for="{ lesson, fullName, sequence } in group.lessons"
            :key="fullName"
            ref="lessonRows"
            :lesson="lesson"
            :sequence="sequence"
            :active="fullName === activeLessonFullName"
            :state="fullName === activeLessonFullName ? activeLessonState : null"
            :editing="editingLesson != null"
            @select="handleSelectLesson(lesson)"
            @restart="handleRestartLesson"
          />
        </ul>
      </template>
    </div>

    <footer class="flex-none p-2">
      <button
        v-radar="{
          name: 'back-to-course-button',
          desc:
            editingLesson != null && editingLesson.canManageCourse !== false
              ? 'Return to this lesson in course management'
              : 'Leave the lesson and open its course page'
        }"
        type="button"
        class="h-[34px] w-full cursor-pointer rounded-md border border-dividing-line-2 bg-grey-100 text-base text-text transition-colors hover:bg-grey-200"
        @click="handleReturnToCourse"
      >
        {{ $t({ en: 'Back to course', zh: '返回课程' }) }}
      </button>
    </footer>
  </div>
</template>
