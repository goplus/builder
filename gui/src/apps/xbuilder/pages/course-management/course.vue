<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { QueryMode } from '@/utils/query'
import { useI18n } from '@/utils/i18n'
import { DefaultException, useMessageHandle } from '@/utils/exception'
import { getCleanupSignal } from '@/utils/disposable'
import { useAsyncComputed, usePageTitle } from '@/utils/utils'
import { useDragSortable } from '@/utils/drag-and-drop'
import type { ProjectIdentifier } from '@/utils/project-route'
import { deleteProject, stringifyProjectFullName, type ProjectRecordData } from '@/apis/project'
import { getCourse, type Course, type CourseUnit } from '@/apis/course'
import { createFileWithUniversalUrl } from '@/models/common/cloud/file'
import { useLessonChangesInCourse, useDeleteCourse, useCourseWithLessons, useUpdateCourse } from '@/stores/course'
import { useSignedIn } from '@/stores/user'
import {
  UIButton,
  UIEmpty,
  UIError,
  UIIcon,
  UIImg,
  UILoading,
  UITag,
  useConfirmDialog,
  useMessage,
  useModal
} from '@/components/ui'
import LessonItem from '@/components/course/management/LessonItem.vue'
import LessonItemCornerMenu from '@/components/course/management/LessonItemCornerMenu.vue'
import CourseDrawer from '@/components/course/management/CourseDrawer.vue'
import UnitHeaderItem from '@/components/course/management/UnitHeaderItem.vue'
import { useLocalEdits, WriteQueue } from '@/components/course/management/local-edits'
import UnitTitleModal from '@/components/course/management/UnitTitleModal.vue'
import {
  addUnit,
  getRemovalTargetIndex,
  moveLessonInUnitList,
  moveLessonToUnit,
  moveUnit,
  removeUnit,
  renameUnit,
  splitUnitAt,
  toUnitList,
  toUnitsParams,
  type UnitListItem
} from '@/components/course/management/units'
import { getUnitLabel } from '@/components/tutorials/units'
import LessonCreateModal from '@/components/course/management/LessonCreateModal.vue'
import { courseKindNames } from '@/components/course/management/kind'
import { useCourseFileActions } from '@/components/course/management/course-file-actions'
import { usePageModals } from '@/components/course/management/page-modals'
import { deleteCourseWithLessons } from '@/components/course/management/course-deletion'
import ListControls from '@/components/course/management/ListControls.vue'
import ListSections from '@/components/course/management/ListSections.vue'
import {
  matchesQuery,
  placeReordered,
  sectionByTitle,
  sectionByUpdatedAt,
  titleIndex,
  updatedAtIndex
} from '@/components/course/management/list-view'
import { useListViewQuery } from '@/components/course/management/list-view-query'
import { getLessonEditorRoute, getCourseManagementRoute } from '@/apps/xbuilder/router'

const props = defineProps<{
  courseIdInput: string
}>()

const i18n = useI18n()
const m = useMessage()
const confirm = useConfirmDialog()
const router = useRouter()
const signedIn = useSignedIn()
const updateCourse = useUpdateCourse()
const { invalidateLessons } = useLessonChangesInCourse()
const deleteCourse = useDeleteCourse()
const fileActions = useCourseFileActions()
const invokeCourseDrawer = useModal(CourseDrawer)
const invokeLessonCreateModal = useModal(LessonCreateModal)
const invokeUnitTitleModal = useModal(UnitTitleModal)

const courseWithLessonsQuery = useCourseWithLessons(() => props.courseIdInput, { mode: QueryMode.Snapshot })
const course = computed(() => courseWithLessonsQuery.data.value?.course ?? null)
// Only the author's own courses are managed here; another author's could be read but not changed.
const isOwnCourse = computed(() => course.value != null && course.value.owner === signedIn.username)

usePageTitle(() => {
  const title = course.value?.title
  const page = { en: 'Course management', zh: '课程管理' }
  // Course titles are not localized, so the same string is used for both languages.
  return title == null ? page : [{ en: title, zh: title }, page]
})

const thumbnailUrl = useAsyncComputed(async (onCleanup) => {
  const thumbnail = course.value?.thumbnail
  if (thumbnail == null || thumbnail === '') return null
  return createFileWithUniversalUrl(thumbnail).url(onCleanup)
})

// The lesson order and the units are both written to the order of the course's lessons, so they share a queue.
const courseWrites = new WriteQueue()

/** The lessons as shown, which a drag reorders before the server has the new order. */
const { value: lessons, edit: editLessons } = useLocalEdits(
  () => courseWithLessonsQuery.data.value?.lessons ?? [],
  courseWrites
)

const { query, sortBy } = useListViewQuery()
const shownLessons = computed(() => lessons.value.filter((lesson) => matchesQuery([lesson.displayName], query.value)))
const sections = computed(() => {
  if (sortBy.value === 'title') return sectionByTitle(shownLessons.value, (lesson) => lesson.displayName)
  if (sortBy.value === 'updatedAt') return sectionByUpdatedAt(shownLessons.value, (lesson) => lesson.updatedAt)
  return []
})
// A course of a few lessons is seen at a glance, without an index.
const indexMinLessonCount = 20

async function refetch() {
  await courseWrites.settled()
  if (!pageSignal.aborted) courseWithLessonsQuery.refetch()
}

const listRef = ref<HTMLElement>()

const handleSorted = useMessageHandle(
  async (oldIndex: number, newIndex: number) => {
    const activeCourse = course.value
    if (activeCourse == null) return
    const reorderedShown = [...shownLessons.value]
    const [moved] = reorderedShown.splice(oldIndex, 1)
    reorderedShown.splice(newIndex, 0, moved)
    const reordered = placeReordered(lessons.value, reorderedShown, (lesson) => lesson.id)
    try {
      await editLessons(reordered, async (edited) => {
        await updateCourse(activeCourse.id, { lessons: edited.map(fullName) })
      })
    } catch (e) {
      refetch()
      throw e
    }
  },
  { en: 'Failed to reorder lessons', zh: '调整目录顺序失败' }
).fn

useDragSortable(shownLessons, listRef, {
  ghostClass: 'sortable-ghost-item',
  onSorted: handleSorted
})

/** The units as shown, which an edit changes before the server has them. */
const { value: units, edit: editUnits } = useLocalEdits<CourseUnit[]>(() => course.value?.units ?? [], courseWrites)

const { keepPageFor } = usePageModals()

const pageSignal = getCleanupSignal(onUnmounted)

/** Open a dialog once the edits made so far are written, the page kept from the start: what it does starts from them. */
function openAfterEdits<T>(open: () => Promise<T>) {
  return keepPageFor(
    courseWrites.settled().then(() => {
      // The page also goes without being left, as when the author signs out.
      pageSignal.throwIfAborted()
      return open()
    })
  )
}

const isDivided = computed(() => units.value.length > 0)

function fullName(lesson: ProjectRecordData) {
  return stringifyProjectFullName(lesson.owner, lesson.name)
}

const lessonsByFullName = computed(() => new Map(lessons.value.map((lesson) => [fullName(lesson), lesson])))
/** The units and their lessons as listed: with a search, only the lessons that match, under every unit. */
const shownUnitList = computed(() =>
  toUnitList(units.value).flatMap(
    (item): Array<Extract<UnitListItem, { type: 'unit' }> | { type: 'lesson'; lesson: ProjectRecordData }> => {
      if (item.type === 'unit') return [item]
      const lesson = lessonsByFullName.value.get(item.lessonFullName)
      return lesson != null && matchesQuery([lesson.displayName], query.value) ? [{ type: 'lesson', lesson }] : []
    }
  )
)
// A lesson moved in a list that leaves some out would take its place among them, so only the whole list is dragged.
const canDragUnitList = computed(() => shownUnitList.value.length === toUnitList(units.value).length)

const unitListRef = ref<HTMLElement>()

async function writeUnits(course: Course, edited: CourseUnit[]) {
  const params = toUnitsParams(edited, units.value)
  try {
    await editUnits(edited, async () => {
      const saved = await updateCourse(course.id, params)
      return saved.units
    })
  } catch (e) {
    refetch()
    throw e
  }
}

/** The units changed while a dialog about them was open, as when an edit made before it failed. */
function unitsChanged() {
  return new DefaultException({
    en: 'the units have changed, please try again',
    zh: '单元已发生变化，请重试'
  })
}

/** Where the unit is now, which an edit failing while a dialog was open may have changed. */
function findUnitIndex(unitID: string) {
  const unitIndex = units.value.findIndex((unit) => unit.id === unitID)
  if (unitIndex < 0) throw unitsChanged()
  return unitIndex
}

const handleUnitListSorted = useMessageHandle(
  async (oldIndex: number, newIndex: number) => {
    const activeCourse = course.value
    if (activeCourse == null) return
    await writeUnits(activeCourse, moveLessonInUnitList(units.value, oldIndex, newIndex))
  },
  { en: 'Failed to move lesson', zh: '移动这节课失败' }
).fn

useDragSortable(() => (canDragUnitList.value ? shownUnitList.value : null), unitListRef, {
  ghostClass: 'sortable-ghost-item',
  filterItem: (item) => (item as UnitListItem).type === 'unit',
  // Every lesson is in a unit; one dropped before the first header would be put back, leaving the list out of step.
  filterMove: (_, newIndex) => newIndex === 0,
  onSorted: handleUnitListSorted
})

function askUnitTitle(action: { en: string; zh: string }, title = '') {
  return keepPageFor(invokeUnitTitleModal({ action, title }))
}

const handleAddUnit = useMessageHandle(
  async (course: Course) => {
    const title = await askUnitTitle({ en: 'New unit', zh: '新建单元' })
    // The lessons as shown, in an order a reorder still being written may have given them, go into the first unit.
    const lessonFullNames = lessons.value.map(fullName)
    await writeUnits(course, addUnit(units.value, title, lessonFullNames))
  },
  { en: 'Failed to add unit', zh: '新建单元失败' }
).fn

const handleRenameUnit = useMessageHandle(
  async (course: Course, unitID: string) => {
    const title = await askUnitTitle({ en: 'Rename unit', zh: '重命名单元' }, units.value[findUnitIndex(unitID)].title)
    await writeUnits(course, renameUnit(units.value, findUnitIndex(unitID), title))
  },
  { en: 'Failed to rename unit', zh: '重命名单元失败' }
).fn

const handleMoveUnit = useMessageHandle(
  (course: Course, unitIndex: number, offset: number) => writeUnits(course, moveUnit(units.value, unitIndex, offset)),
  { en: 'Failed to move unit', zh: '移动单元失败' }
).fn

/** What deleting the unit does: how many lessons it has, and the unit they join, or none if it is the only one. */
function getUnitRemoval(unitIndex: number) {
  const unit = units.value[unitIndex]
  const intoIndex = getRemovalTargetIndex(units.value, unitIndex)
  return {
    lessonCount: unit.lessons.length,
    intoUnitID: intoIndex == null ? null : units.value[intoIndex].id
  }
}

function describeUnitRemoval(unitIndex: number): { en: string; zh: string } {
  const unit = units.value[unitIndex]
  const count = unit.lessons.length
  const intoIndex = getRemovalTargetIndex(units.value, unitIndex)
  if (intoIndex == null) {
    return {
      en: `Delete "${unit.title}"? The course will no longer be divided into units; its lessons keep their order.`,
      zh: `确定删除“${unit.title}”吗？删除后课程不再分单元，课的顺序保持不变。`
    }
  }
  if (count === 0) return { en: `Delete "${unit.title}"?`, zh: `确定删除“${unit.title}”吗？` }
  const into =
    intoIndex > unitIndex ? { en: 'the next unit', zh: '下一个单元' } : { en: 'the unit before', zh: '上一个单元' }
  return {
    en: `Delete "${unit.title}"? Its ${count} lesson${count === 1 ? '' : 's'} will join ${into.en}.`,
    zh: `确定删除“${unit.title}”吗？其中的 ${count} 节课会并入${into.zh}。`
  }
}

const handleRemoveUnit = useMessageHandle(
  async (course: Course, unitID: string) => {
    const askedIndex = findUnitIndex(unitID)
    const asked = getUnitRemoval(askedIndex)
    await keepPageFor(
      confirm({
        title: i18n.t({ en: 'Delete unit', zh: '删除单元' }),
        content: i18n.t(describeUnitRemoval(askedIndex)),
        confirmText: i18n.t({ en: 'Delete', zh: '删除' })
      })
    )
    const unitIndex = findUnitIndex(unitID)
    const removal = getUnitRemoval(unitIndex)
    if (removal.lessonCount !== asked.lessonCount || removal.intoUnitID !== asked.intoUnitID) throw unitsChanged()
    if (units.value.length === 1) {
      // The undivided list must keep the order shown in the last unit.
      lessons.value = units.value[0].lessons.flatMap((id) => lessonsByFullName.value.get(id) ?? [])
    }
    await writeUnits(course, removeUnit(units.value, unitIndex))
  },
  { en: 'Failed to delete unit', zh: '删除单元失败' }
).fn

const handleSplitUnit = useMessageHandle(
  async (course: Course, lesson: ProjectRecordData) => {
    const title = await askUnitTitle({ en: 'New unit', zh: '新建单元' })
    if (!canSplitAt(fullName(lesson))) throw unitsChanged()
    await writeUnits(course, splitUnitAt(units.value, fullName(lesson), title))
  },
  { en: 'Failed to add unit', zh: '新建单元失败' }
).fn

const handleMoveLessonToUnit = useMessageHandle(
  (course: Course, lesson: ProjectRecordData, unitIndex: number) =>
    writeUnits(course, moveLessonToUnit(units.value, fullName(lesson), unitIndex)),
  { en: 'Failed to move lesson', zh: '移动这节课失败' }
).fn

/** The other units a lesson can be moved to. */
function getMoveTargets(lessonFullName: string) {
  return units.value.flatMap((unit, unitIndex) =>
    unit.lessons.includes(lessonFullName) ? [] : [{ unitIndex, label: getUnitLabel(unitIndex) }]
  )
}

/** Whether a new unit can start at the lesson: it is not the first of its unit. */
function canSplitAt(lessonFullName: string) {
  return units.value.some((unit) => unit.lessons.indexOf(lessonFullName) > 0)
}

function handleBack() {
  // Back to the list as the author left it, filter included, when that is where they came from.
  const back = router.options.history.state.back
  if (typeof back === 'string' && back.split('?')[0] === getCourseManagementRoute()) router.back()
  else router.push(getCourseManagementRoute())
}

function openInLessonEditor(course: Course, lesson: ProjectIdentifier) {
  return router.push(getLessonEditorRoute({ owner: lesson.owner, name: lesson.name, courseID: course.id }))
}

const handleCreateLesson = useMessageHandle(
  async (course: Course, options: { unitID?: string; source?: ProjectRecordData } = {}) => {
    // A queued lesson or unit edit could overwrite the lesson list written by the creation modal.
    const name = await openAfterEdits(() => invokeLessonCreateModal({ course, lessons: lessons.value, ...options }))
    await openInLessonEditor(course, { owner: course.owner, name })
  }
).fn

const handleRemoveLesson = useMessageHandle(
  async (lesson: ProjectRecordData) => {
    await keepPageFor(
      confirm({
        type: 'warning',
        title: i18n.t({ en: 'Delete lesson', zh: '删除这节课' }),
        content: i18n.t({
          en: `Delete "${lesson.displayName}"? This cannot be undone.`,
          zh: `确定删除“${lesson.displayName}”吗？此操作不可撤销。`
        }),
        confirmText: i18n.t({ en: 'Delete', zh: '删除' })
      })
    )
    await m.withLoading(
      deleteProject(lesson.owner, lesson.name),
      i18n.t({ en: 'Deleting lesson', zh: '正在删除这节课' })
    )
    invalidateLessons()
    refetch()
  },
  { en: 'Failed to delete lesson', zh: '删除这节课失败' }
).fn

const handleEditCourse = useMessageHandle(async (course: Course) => {
  await openAfterEdits(() => invokeCourseDrawer({ course, kind: course.kind, order: course.order }))
  refetch()
}).fn

const handleExport = useMessageHandle(
  // The course is read again once the edits are written, as the one shown may be from before them.
  (course: Course) => openAfterEdits(async () => fileActions.exportCourse(await getCourse(course.id))),
  { en: 'Failed to export course file', zh: '导出课程文件失败' }
).fn

const handleImport = useMessageHandle(
  async (course: Course) => {
    try {
      // An import replaces the lessons and units of the course, which edits still being written would overwrite.
      await openAfterEdits(() => fileActions.importIntoCourse(course))
    } finally {
      refetch()
    }
  },
  { en: 'Failed to import course file', zh: '导入课程文件失败' }
).fn

const handleRemoveCourse = useMessageHandle(
  async (course: Course) => {
    const lessonCount = course.lessons.length
    await keepPageFor(
      confirm({
        type: 'warning',
        title: i18n.t({ en: 'Delete course', zh: '删除课程' }),
        content: i18n.t({
          en: `Delete "${course.title}" and its ${lessonCount} lesson${lessonCount === 1 ? '' : 's'}? This cannot be undone.`,
          zh: `确定删除“${course.title}”及其中的 ${lessonCount} 节课吗？此操作不可撤销。`
        }),
        confirmText: i18n.t({ en: 'Delete', zh: '删除' })
      })
    )
    try {
      await m.withLoading(
        deleteCourseWithLessons(course.id, deleteCourse),
        i18n.t({ en: 'Deleting course', zh: '正在删除课程' })
      )
    } catch (e) {
      invalidateLessons()
      refetch()
      throw e
    }
    await router.push(getCourseManagementRoute())
  },
  { en: 'Failed to delete course', zh: '删除课程失败' }
).fn
</script>

<template>
  <div class="flex flex-col gap-6">
    <header class="flex min-h-10 items-center gap-3">
      <UIButton
        v-radar="{ name: 'back-button', desc: 'Click to go back to the list of courses' }"
        type="white"
        class="flex-none"
        icon="back"
        @click="handleBack"
      >
        {{ $t({ en: 'Back', zh: '返回' }) }}
      </UIButton>
      <template v-if="course != null">
        <h1 class="m-0 truncate text-2xl text-title">{{ course.title }}</h1>
        <UITag :color="course.kind === 'playground' ? 'primary' : 'default'">
          {{ $t(courseKindNames[course.kind]) }}
        </UITag>
      </template>
    </header>

    <UILoading v-if="courseWithLessonsQuery.isLoading.value" class="h-80" :mask="false" />
    <UIError
      v-else-if="courseWithLessonsQuery.error.value != null"
      class="h-80"
      :retry="courseWithLessonsQuery.refetch"
    >
      {{ $t(courseWithLessonsQuery.error.value.userMessage) }}
    </UIError>
    <UIError v-else-if="course != null && !isOwnCourse" class="h-80">
      {{ $t({ en: 'You can’t manage this course', zh: '无法管理这门课程' }) }}
      <template #sub-message>
        {{ $t({ en: 'You can only manage your own courses.', zh: '你只能管理自己的课程。' }) }}
      </template>
    </UIError>
    <template v-else-if="course != null">
      <section class="flex gap-6 rounded-lg bg-grey-100 p-6">
        <UIImg class="h-40 w-58 shrink-0 rounded-md" :src="thumbnailUrl" size="cover" />
        <div class="min-w-0 flex-1 flex flex-col gap-2">
          <p class="m-0 whitespace-pre-wrap text-grey-800">
            {{ course.description }}
          </p>
          <div class="mt-auto flex flex-wrap gap-3">
            <UIButton
              v-radar="{ name: 'edit-course-button', desc: 'Click to edit the title, cover and description' }"
              type="secondary"
              @click="handleEditCourse(course)"
            >
              <template #icon><UIIcon type="edit" /></template>
              {{ $t({ en: 'Edit course', zh: '编辑课程' }) }}
            </UIButton>
            <UIButton
              v-radar="{ name: 'export-button', desc: 'Click to export the course to a file' }"
              type="neutral"
              @click="handleExport(course)"
            >
              {{ $t({ en: 'Export to file', zh: '导出到文件' }) }}
            </UIButton>
            <UIButton
              v-radar="{
                name: 'import-button',
                desc: 'Click to replace the lessons with those of a course file'
              }"
              type="neutral"
              @click="handleImport(course)"
            >
              <template #icon><UIIcon type="upload" /></template>
              {{ $t({ en: 'Import from file', zh: '从文件导入' }) }}
            </UIButton>
            <UIButton
              v-radar="{ name: 'delete-course-button', desc: 'Click to delete the course and its lessons' }"
              type="red"
              @click="handleRemoveCourse(course)"
            >
              <template #icon><UIIcon type="trash" /></template>
              {{ $t({ en: 'Delete course', zh: '删除课程' }) }}
            </UIButton>
          </div>
        </div>
      </section>

      <section class="flex flex-col gap-4">
        <header class="flex flex-wrap items-center gap-4">
          <h2 class="m-0 text-xl text-title">
            {{ $t({ en: `Lessons (${lessons.length})`, zh: `${lessons.length} 节课` }) }}
          </h2>
          <ListControls
            v-model:query="query"
            v-model:sort-by="sortBy"
            class="flex-1"
            :placeholder="$t({ en: 'Search lessons', zh: '搜索' })"
          />
          <UIButton
            v-radar="{ name: 'add-unit-button', desc: 'Click to add a unit to the course' }"
            type="secondary"
            @click="handleAddUnit(course)"
          >
            <template #icon><UIIcon type="plus" /></template>
            {{ $t({ en: 'New unit', zh: '新建单元' }) }}
          </UIButton>
          <UIButton
            v-radar="{ name: 'create-lesson-button', desc: 'Create a lesson in this course' }"
            type="primary"
            @click="handleCreateLesson(course)"
          >
            <template #icon><UIIcon type="plus" /></template>
            {{ $t({ en: 'Create lesson', zh: '新建一课' }) }}
          </UIButton>
        </header>

        <UIEmpty v-if="lessons.length === 0 && !isDivided" size="large">
          {{ $t({ en: 'No lessons yet', zh: '暂时没有内容' }) }}
        </UIEmpty>
        <UIEmpty v-else-if="shownLessons.length === 0 && (!isDivided || query !== '')" size="large">
          {{ $t({ en: 'No lessons found', zh: '未找到相关内容' }) }}
        </UIEmpty>
        <ListSections
          v-else-if="sortBy !== 'order'"
          :sections="sections"
          :index="sortBy === 'title' ? titleIndex : updatedAtIndex"
          :show-index="lessons.length >= indexMinLessonCount"
        >
          <template #default="{ section }">
            <ul class="m-0 flex flex-wrap gap-5 p-0">
              <LessonItem
                v-for="lesson in section.items"
                :key="lesson.id"
                v-radar="{
                  name: 'lesson-item',
                  desc: 'Click to edit the lesson',
                  attrs: { name: lesson.displayName }
                }"
                :lesson="lesson"
                @click="openInLessonEditor(course, lesson)"
              >
                <LessonItemCornerMenu
                  :move-targets="getMoveTargets(fullName(lesson))"
                  :can-split="canSplitAt(fullName(lesson))"
                  @edit="openInLessonEditor(course, lesson)"
                  @duplicate="handleCreateLesson(course, { source: lesson })"
                  @split="handleSplitUnit(course, lesson)"
                  @move-to-unit="handleMoveLessonToUnit(course, lesson, $event)"
                  @remove="handleRemoveLesson(lesson)"
                />
              </LessonItem>
            </ul>
          </template>
        </ListSections>
        <ul
          v-else-if="isDivided"
          ref="unitListRef"
          v-radar="{
            name: 'unit-list',
            desc: 'The units of the course, each followed by its lessons, which can be dragged to reorder them or to move them to another unit'
          }"
          class="m-0 flex flex-wrap gap-5 p-0"
        >
          <template
            v-for="item in shownUnitList"
            :key="item.type === 'unit' ? `unit:${units[item.unitIndex].id}` : item.lesson.id"
          >
            <UnitHeaderItem
              v-if="item.type === 'unit'"
              :unit-index="item.unitIndex"
              :title="units[item.unitIndex].title"
              :lesson-count="units[item.unitIndex].lessons.length"
              :can-move-up="item.unitIndex > 0"
              :can-move-down="item.unitIndex < units.length - 1"
              @create-lesson="handleCreateLesson(course, { unitID: units[item.unitIndex].id })"
              @rename="handleRenameUnit(course, units[item.unitIndex].id)"
              @move-up="handleMoveUnit(course, item.unitIndex, -1)"
              @move-down="handleMoveUnit(course, item.unitIndex, 1)"
              @remove="handleRemoveUnit(course, units[item.unitIndex].id)"
            />
            <LessonItem
              v-else
              v-radar="{
                name: 'lesson-item',
                desc: 'Click to edit the lesson',
                attrs: { name: item.lesson.displayName }
              }"
              :lesson="item.lesson"
              @click="openInLessonEditor(course, item.lesson)"
            >
              <LessonItemCornerMenu
                :move-targets="getMoveTargets(fullName(item.lesson))"
                :can-split="canSplitAt(fullName(item.lesson))"
                @edit="openInLessonEditor(course, item.lesson)"
                @duplicate="handleCreateLesson(course, { source: item.lesson })"
                @split="handleSplitUnit(course, item.lesson)"
                @move-to-unit="handleMoveLessonToUnit(course, item.lesson, $event)"
                @remove="handleRemoveLesson(item.lesson)"
              />
            </LessonItem>
          </template>
        </ul>
        <ul
          v-else
          ref="listRef"
          v-radar="{ name: 'lesson-list', desc: 'The lessons in the course, which can be dragged to reorder' }"
          class="m-0 flex flex-wrap gap-5 p-0"
        >
          <LessonItem
            v-for="lesson in shownLessons"
            :key="lesson.id"
            v-radar="{
              name: 'lesson-item',
              desc: 'Click to edit the lesson',
              attrs: { name: lesson.displayName }
            }"
            :lesson="lesson"
            @click="openInLessonEditor(course, lesson)"
          >
            <LessonItemCornerMenu
              @edit="openInLessonEditor(course, lesson)"
              @duplicate="handleCreateLesson(course, { source: lesson })"
              @remove="handleRemoveLesson(lesson)"
            />
          </LessonItem>
        </ul>
      </section>
    </template>
  </div>
</template>

<style scoped>
ul :deep(.sortable-ghost-item) {
  opacity: 0.4;
}
</style>
