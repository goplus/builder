<script setup lang="ts">
import { cloneDeep } from 'lodash'
import { nanoid } from 'nanoid'
import { computed, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { QueryMode } from '@/utils/query'
import { useI18n } from '@/utils/i18n'
import { DefaultException, useMessageHandle } from '@/utils/exception'
import { getCleanupSignal } from '@/utils/disposable'
import { useAsyncComputed, usePageTitle } from '@/utils/utils'
import { useDragSortable } from '@/utils/drag-and-drop'
import { courseTitleMaxLength, isGuidedCourse, type Course } from '@/apis/course'
import { getCourseSeries, type CourseSeries, type CourseSeriesUnit } from '@/apis/course-series'
import { createFileWithUniversalUrl } from '@/models/common/cloud'
import { useDeleteCourse } from '@/stores/course'
import { useDeleteCourseSeries, useSeriesWithCourses, useUpdateCourseSeries } from '@/stores/course-series'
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
import CourseItem from '@/components/course/management/CourseItem.vue'
import CourseItemCornerMenu from '@/components/course/management/CourseItemCornerMenu.vue'
import CourseSeriesDrawer from '@/components/course/management/CourseSeriesDrawer.vue'
import UnitHeaderItem from '@/components/course/management/UnitHeaderItem.vue'
import { useLocalEdits, WriteQueue } from '@/components/course/management/local-edits'
import UnitTitleModal from '@/components/course/management/UnitTitleModal.vue'
import {
  addUnit,
  getRemovalTargetIndex,
  moveCourseInUnitList,
  moveCourseToUnit,
  moveUnit,
  removeUnit,
  renameUnit,
  splitUnitAt,
  toUnitList,
  toUnitsParams,
  type UnitListItem
} from '@/components/course/management/units'
import { getUnitLabel } from '@/components/tutorials/units'
import GuidedCourseDrawer from '@/components/course/management/GuidedCourseDrawer.vue'
import PlaygroundCourseDrawer from '@/components/course/management/PlaygroundCourseDrawer.vue'
import { courseKindNames } from '@/components/course/management/kind'
import { useCourseSeriesFileActions } from '@/components/course/management/series-file-actions'
import { usePageModals } from '@/components/course/management/page-modals'
import { deleteCourseSeriesWithCourses } from '@/components/course/management/series-deletion'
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
import { getCourseEditorRoute, getCourseManagementRoute } from '@/apps/xbuilder/router'

const props = defineProps<{
  courseSeriesIdInput: string
}>()

const i18n = useI18n()
const m = useMessage()
const confirm = useConfirmDialog()
const router = useRouter()
const signedIn = useSignedIn()
const updateCourseSeries = useUpdateCourseSeries()
const deleteCourse = useDeleteCourse()
const deleteCourseSeries = useDeleteCourseSeries()
const fileActions = useCourseSeriesFileActions()
const invokeSeriesDrawer = useModal(CourseSeriesDrawer)
const invokeGuidedCourseDrawer = useModal(GuidedCourseDrawer)
const invokePlaygroundCourseDrawer = useModal(PlaygroundCourseDrawer)
const invokeUnitTitleModal = useModal(UnitTitleModal)

const seriesWithCoursesQuery = useSeriesWithCourses(() => props.courseSeriesIdInput, { mode: QueryMode.Snapshot })
const courseSeries = computed(() => seriesWithCoursesQuery.data.value?.series ?? null)
// Only the author's own series are managed here; another author's could be read but not changed.
const isOwnSeries = computed(() => courseSeries.value != null && courseSeries.value.owner === signedIn.username)

usePageTitle(() => {
  const title = courseSeries.value?.title
  const page = { en: 'Course management', zh: '课程管理' }
  // Series titles are not localized, so the same string is used for both languages.
  return title == null ? page : [{ en: title, zh: title }, page]
})

const thumbnailUrl = useAsyncComputed(async (onCleanup) => {
  const thumbnail = courseSeries.value?.thumbnail
  if (thumbnail == null || thumbnail === '') return null
  return createFileWithUniversalUrl(thumbnail).url(onCleanup)
})

// The course order and the units are both written to the order of the series' courses, so they share a queue.
const seriesWrites = new WriteQueue()

/** The courses as shown, which a drag reorders before the server has the new order. */
const { value: courses, edit: editCourses } = useLocalEdits(
  () => seriesWithCoursesQuery.data.value?.courses ?? [],
  seriesWrites
)

// Copies are a page-local UI preview and never receive a server course ID.
const localCopyIDs = ref(new Set<string>())
const isLocalCopy = (course: Course) => localCopyIDs.value.has(course.id)

const { query, sortBy } = useListViewQuery()
const shownCourses = computed(() => courses.value.filter((course) => matchesQuery([course.title], query.value)))
const sections = computed(() => {
  if (sortBy.value === 'title') return sectionByTitle(shownCourses.value, (course) => course.title)
  if (sortBy.value === 'updatedAt') return sectionByUpdatedAt(shownCourses.value, (course) => course.updatedAt)
  return []
})
// A series of a few courses is seen at a glance, without an index.
const indexMinCourseCount = 20

async function refetch() {
  await seriesWrites.settled()
  clearLocalCopies()
  if (!pageSignal.aborted) seriesWithCoursesQuery.refetch()
}

const listRef = ref<HTMLElement>()

const handleSorted = useMessageHandle(
  async (oldIndex: number, newIndex: number) => {
    const series = courseSeries.value
    if (series == null) return
    const reorderedShown = [...shownCourses.value]
    const [moved] = reorderedShown.splice(oldIndex, 1)
    reorderedShown.splice(newIndex, 0, moved)
    const reordered = placeReordered(courses.value, reorderedShown, (course) => course.id)
    if (isLocalCopy(shownCourses.value[oldIndex])) {
      courses.value = reordered
      return
    }
    const savedOrder = reordered.filter((course) => !isLocalCopy(course))
    clearLocalCopies()
    try {
      await editCourses(savedOrder, async (edited) => {
        await updateCourseSeries(series.id, { courseIDs: edited.map((course) => course.id) })
      })
    } catch (e) {
      refetch()
      throw e
    }
  },
  { en: 'Failed to reorder courses', zh: '调整课程顺序失败' }
).fn

useDragSortable(shownCourses, listRef, {
  ghostClass: 'sortable-ghost-item',
  onSorted: handleSorted
})

/** The units as shown, which an edit changes before the server has them. */
const { value: units, edit: editUnits } = useLocalEdits<CourseSeriesUnit[]>(
  () => courseSeries.value?.units ?? [],
  seriesWrites
)

function clearLocalCopies() {
  if (localCopyIDs.value.size === 0) return
  courses.value = courses.value.filter((course) => !isLocalCopy(course))
  units.value = units.value.map((unit) => ({
    ...unit,
    courseIDs: unit.courseIDs.filter((id) => !localCopyIDs.value.has(id))
  }))
  localCopyIDs.value.clear()
}

watch([() => props.courseSeriesIdInput, () => signedIn.username], clearLocalCopies)

const { keepPageFor } = usePageModals()

const pageSignal = getCleanupSignal(onUnmounted)

/** Open a dialog once the edits made so far are written, the page kept from the start: what it does starts from them. */
function openAfterEdits<T>(open: () => Promise<T>) {
  return keepPageFor(
    seriesWrites.settled().then(() => {
      // The page also goes without being left, as when the author signs out.
      pageSignal.throwIfAborted()
      return open()
    })
  )
}

const isDivided = computed(() => units.value.length > 0)

const coursesByID = computed(() => new Map(courses.value.map((course) => [course.id, course])))
/** The units and their courses as listed: with a search, only the courses that match, under every unit. */
const shownUnitList = computed(() =>
  toUnitList(units.value).flatMap(
    (item): Array<Extract<UnitListItem, { type: 'unit' }> | { type: 'course'; course: Course }> => {
      if (item.type === 'unit') return [item]
      const course = coursesByID.value.get(item.courseID)
      return course != null && matchesQuery([course.title], query.value) ? [{ type: 'course', course }] : []
    }
  )
)
// A course moved in a list that leaves some out would take its place among them, so only the whole list is dragged.
const canDragUnitList = computed(() => shownUnitList.value.length === toUnitList(units.value).length)

const unitListRef = ref<HTMLElement>()

async function writeUnits(series: CourseSeries, edited: CourseSeriesUnit[]) {
  edited = edited.map((unit) => ({ ...unit, courseIDs: unit.courseIDs.filter((id) => !localCopyIDs.value.has(id)) }))
  clearLocalCopies()
  try {
    await editUnits(edited, async (units) => {
      const saved = await updateCourseSeries(series.id, toUnitsParams(units))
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
    en: 'The units have changed meanwhile, please try again',
    zh: '单元在这期间有变化，请重新操作'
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
    const series = courseSeries.value
    if (series == null) return
    const edited = moveCourseInUnitList(units.value, oldIndex, newIndex)
    const moved = shownUnitList.value[oldIndex]
    if (moved.type === 'course' && isLocalCopy(moved.course)) units.value = edited
    else await writeUnits(series, edited)
  },
  { en: 'Failed to move course', zh: '移动课程失败' }
).fn

useDragSortable(() => (canDragUnitList.value ? shownUnitList.value : null), unitListRef, {
  ghostClass: 'sortable-ghost-item',
  filterItem: (item) => (item as UnitListItem).type === 'unit',
  // Every course is in a unit; one dropped before the first header would be put back, leaving the list out of step.
  filterMove: (_, newIndex) => newIndex === 0,
  onSorted: handleUnitListSorted
})

function askUnitTitle(action: { en: string; zh: string }, title = '') {
  return keepPageFor(invokeUnitTitleModal({ action, title }))
}

const handleAddUnit = useMessageHandle(
  async (series: CourseSeries) => {
    const title = await askUnitTitle({ en: 'New unit', zh: '新建单元' })
    // The courses as shown, in an order a reorder still being written may have given them, go into the first unit.
    const courseIDs = courses.value.map((course) => course.id)
    await writeUnits(series, addUnit(units.value, title, courseIDs))
  },
  { en: 'Failed to add unit', zh: '新建单元失败' }
).fn

const handleRenameUnit = useMessageHandle(
  async (series: CourseSeries, unitID: string) => {
    const title = await askUnitTitle({ en: 'Rename unit', zh: '重命名单元' }, units.value[findUnitIndex(unitID)].title)
    await writeUnits(series, renameUnit(units.value, findUnitIndex(unitID), title))
  },
  { en: 'Failed to rename unit', zh: '重命名单元失败' }
).fn

const handleMoveUnit = useMessageHandle(
  (series: CourseSeries, unitIndex: number, offset: number) =>
    writeUnits(series, moveUnit(units.value, unitIndex, offset)),
  { en: 'Failed to move unit', zh: '移动单元失败' }
).fn

/** What deleting the unit does: how many courses it has, and the unit they join, or none if it is the only one. */
function getUnitRemoval(unitIndex: number) {
  const unit = units.value[unitIndex]
  const intoIndex = getRemovalTargetIndex(units.value, unitIndex)
  return {
    courseCount: unit.courseIDs.length,
    intoUnitID: intoIndex == null ? null : units.value[intoIndex].id
  }
}

function describeUnitRemoval(unitIndex: number): { en: string; zh: string } {
  const unit = units.value[unitIndex]
  const count = unit.courseIDs.length
  const intoIndex = getRemovalTargetIndex(units.value, unitIndex)
  if (intoIndex == null) {
    return {
      en: `Delete "${unit.title}"? The series will no longer be divided into units; its courses keep their order.`,
      zh: `确定删除“${unit.title}”吗？删除后系列不再分单元，课程保持原来的顺序。`
    }
  }
  if (count === 0) return { en: `Delete "${unit.title}"?`, zh: `确定删除“${unit.title}”吗？` }
  const into =
    intoIndex > unitIndex ? { en: 'the next unit', zh: '下一个单元' } : { en: 'the unit before', zh: '上一个单元' }
  return {
    en: `Delete "${unit.title}"? Its ${count} course${count === 1 ? '' : 's'} will join ${into.en}.`,
    zh: `确定删除“${unit.title}”吗？其中的 ${count} 门课程会并入${into.zh}。`
  }
}

const handleRemoveUnit = useMessageHandle(
  async (series: CourseSeries, unitID: string) => {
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
    if (removal.courseCount !== asked.courseCount || removal.intoUnitID !== asked.intoUnitID) throw unitsChanged()
    if (units.value.length === 1) {
      // The undivided list must keep the order shown in the last unit.
      courses.value = units.value[0].courseIDs.flatMap((id) => coursesByID.value.get(id) ?? [])
    }
    await writeUnits(series, removeUnit(units.value, unitIndex))
  },
  { en: 'Failed to delete unit', zh: '删除单元失败' }
).fn

const handleSplitUnit = useMessageHandle(
  async (series: CourseSeries, course: Course) => {
    const title = await askUnitTitle({ en: 'New unit', zh: '新建单元' })
    if (!canSplitAt(course.id)) throw unitsChanged()
    await writeUnits(series, splitUnitAt(units.value, course.id, title))
  },
  { en: 'Failed to add unit', zh: '新建单元失败' }
).fn

const handleMoveCourseToUnit = useMessageHandle(
  (series: CourseSeries, course: Course, unitIndex: number) =>
    writeUnits(series, moveCourseToUnit(units.value, course.id, unitIndex)),
  { en: 'Failed to move course', zh: '移动课程失败' }
).fn

/** The other units a course can be moved to. */
function getMoveTargets(courseID: string) {
  return units.value.flatMap((unit, unitIndex) =>
    unit.courseIDs.includes(courseID) ? [] : [{ unitIndex, label: getUnitLabel(unitIndex) }]
  )
}

/** Whether a new unit can start at the course: it is not the first of its unit. */
function canSplitAt(courseID: string) {
  return units.value.some((unit) => unit.courseIDs.indexOf(courseID) > 0)
}

function handleBack() {
  // Back to the list as the author left it, filter included, when that is where they came from.
  const back = router.options.history.state.back
  if (typeof back === 'string' && back.split('?')[0] === getCourseManagementRoute()) router.back()
  else router.push(getCourseManagementRoute())
}

function openInCourseEditor(series: CourseSeries, course: Course) {
  if (isLocalCopy(course)) return explainPreviewCopy()
  return router.push(getCourseEditorRoute(series.id, course.id))
}

function explainPreviewCopy() {
  m.info(
    i18n.t({
      en: "This copy is a preview and can't be edited. You can delete it or clear all copies.",
      zh: '此副本仅供预览，无法编辑。你可以删除它，或清除所有副本。'
    })
  )
}

const handleDuplicateCourse = useMessageHandle(
  async (course: Course) => {
    await seriesWrites.settled()
    pageSignal.throwIfAborted()
    const index = courses.value.findIndex((item) => item.id === course.id)
    if (index < 0)
      throw new DefaultException({
        en: 'The source course is no longer available. Refresh the list.',
        zh: '原课程已不存在，请刷新列表。'
      })
    const suffix = i18n.t({ en: ' (copy)', zh: '-副本' })
    const now = new Date().toISOString()
    const copy: Course = {
      ...cloneDeep(course),
      id: `preview-${nanoid()}`,
      title: course.title.slice(0, courseTitleMaxLength - suffix.length).replace(/[\uD800-\uDBFF]$/, '') + suffix,
      createdAt: now,
      updatedAt: now
    }
    localCopyIDs.value.add(copy.id)
    courses.value = [...courses.value.slice(0, index + 1), copy, ...courses.value.slice(index + 1)]
    units.value = units.value.map((unit) => {
      const index = unit.courseIDs.indexOf(course.id)
      return index < 0
        ? unit
        : { ...unit, courseIDs: [...unit.courseIDs.slice(0, index + 1), copy.id, ...unit.courseIDs.slice(index + 1)] }
    })
  },
  { en: 'Failed to duplicate course', zh: '复制课程失败' }
).fn

const handleCreateCourse = useMessageHandle(async (series: CourseSeries, unitID: string | null = null) => {
  // The course is added to the series as the server has it then, which edits still being written would overwrite.
  if (series.kind === 'guided') {
    await openAfterEdits(() => invokeGuidedCourseDrawer({ course: null, courseSeriesID: series.id, unitID }))
    refetch()
    return
  }
  const { course } = await openAfterEdits(() =>
    invokePlaygroundCourseDrawer({ course: null, courseSeriesID: series.id, unitID })
  )
  await openInCourseEditor(series, course)
}).fn

const handleOpenCourse = useMessageHandle(async (series: CourseSeries, course: Course) => {
  if (isLocalCopy(course)) return explainPreviewCopy()
  if (isGuidedCourse(course)) {
    await keepPageFor(invokeGuidedCourseDrawer({ course, courseSeriesID: series.id }))
    refetch()
    return
  }
  const { openEditor } = await keepPageFor(invokePlaygroundCourseDrawer({ course, courseSeriesID: series.id }))
  if (openEditor) await openInCourseEditor(series, course)
  else refetch()
}).fn

const handleRemoveCourse = useMessageHandle(
  async (course: Course) => {
    if (isLocalCopy(course)) {
      courses.value = courses.value.filter((item) => item.id !== course.id)
      units.value = units.value.map((unit) => ({ ...unit, courseIDs: unit.courseIDs.filter((id) => id !== course.id) }))
      localCopyIDs.value.delete(course.id)
      return
    }
    await keepPageFor(
      confirm({
        type: 'warning',
        title: i18n.t({ en: 'Delete course', zh: '删除课程' }),
        content: i18n.t({
          en: `Delete "${course.title}"? This cannot be undone.`,
          zh: `确定删除“${course.title}”吗？此操作不可撤销。`
        }),
        confirmText: i18n.t({ en: 'Delete', zh: '删除' })
      })
    )
    await m.withLoading(deleteCourse(course.id), i18n.t({ en: 'Deleting course', zh: '删除课程中' }))
    refetch()
  },
  { en: 'Failed to delete course', zh: '删除课程失败' }
).fn

const handleEditSeries = useMessageHandle(async (series: CourseSeries) => {
  await openAfterEdits(() => invokeSeriesDrawer({ courseSeries: series, kind: series.kind, order: series.order }))
  refetch()
}).fn

const handleExport = useMessageHandle(
  // The series is read again once the edits are written, as the one shown may be from before them.
  (series: CourseSeries) => openAfterEdits(async () => fileActions.exportSeries(await getCourseSeries(series.id))),
  { en: 'Failed to export course series file', zh: '导出课程系列文件失败' }
).fn

const handleImport = useMessageHandle(
  async (series: CourseSeries) => {
    try {
      // An import replaces the courses and units of the series, which edits still being written would overwrite.
      await openAfterEdits(() => fileActions.importIntoSeries(series))
    } finally {
      refetch()
    }
  },
  { en: 'Failed to import course series file', zh: '导入课程系列文件失败' }
).fn

const handleRemoveSeries = useMessageHandle(
  async (series: CourseSeries) => {
    const courseCount = series.courseIDs.length
    await keepPageFor(
      confirm({
        type: 'warning',
        title: i18n.t({ en: 'Delete course series', zh: '删除课程系列' }),
        content: i18n.t({
          en: `Delete "${series.title}" and its ${courseCount} course${courseCount === 1 ? '' : 's'}? This cannot be undone.`,
          zh: `确定删除“${series.title}”及其中的 ${courseCount} 门课程吗？此操作不可撤销。`
        }),
        confirmText: i18n.t({ en: 'Delete', zh: '删除' })
      })
    )
    try {
      await m.withLoading(
        deleteCourseSeriesWithCourses(series.id, { deleteCourse, deleteCourseSeries }),
        i18n.t({ en: 'Deleting course series', zh: '删除课程系列中' })
      )
    } catch (e) {
      refetch()
      throw e
    }
    await router.push(getCourseManagementRoute())
  },
  { en: 'Failed to delete course series', zh: '删除课程系列失败' }
).fn
</script>

<template>
  <div class="flex flex-col gap-6">
    <header class="flex min-h-10 items-center gap-3">
      <UIButton
        v-radar="{ name: 'back-button', desc: 'Click to go back to the list of course series' }"
        type="white"
        class="flex-none"
        icon="back"
        @click="handleBack"
      >
        {{ $t({ en: 'Back', zh: '返回' }) }}
      </UIButton>
      <template v-if="courseSeries != null">
        <h1 class="m-0 truncate text-2xl text-title">{{ courseSeries.title }}</h1>
        <UITag :color="courseSeries.kind === 'playground' ? 'primary' : 'default'">
          {{ $t(courseKindNames[courseSeries.kind]) }}
        </UITag>
      </template>
    </header>

    <UILoading v-if="seriesWithCoursesQuery.isLoading.value" class="h-80" :mask="false" />
    <UIError
      v-else-if="seriesWithCoursesQuery.error.value != null"
      class="h-80"
      :retry="seriesWithCoursesQuery.refetch"
    >
      {{ $t(seriesWithCoursesQuery.error.value.userMessage) }}
    </UIError>
    <UIError v-else-if="courseSeries != null && !isOwnSeries" class="h-80">
      {{ $t({ en: 'This course series is not yours', zh: '这个课程系列不属于你' }) }}
      <template #sub-message>
        {{ $t({ en: 'Only your own course series are managed here.', zh: '这里只能管理你自己的课程系列。' }) }}
      </template>
    </UIError>
    <template v-else-if="courseSeries != null">
      <section class="flex gap-6 rounded-lg bg-grey-100 p-6">
        <UIImg class="h-40 w-58 shrink-0 rounded-md" :src="thumbnailUrl" size="cover" />
        <div class="min-w-0 flex-1 flex flex-col gap-2">
          <p class="m-0 whitespace-pre-wrap text-grey-800">
            {{ courseSeries.description }}
          </p>
          <div class="mt-auto flex flex-wrap gap-3">
            <UIButton
              v-radar="{ name: 'edit-series-button', desc: 'Click to edit the title, thumbnail and description' }"
              type="secondary"
              @click="handleEditSeries(courseSeries)"
            >
              <template #icon><UIIcon type="edit" /></template>
              {{ $t({ en: 'Edit series', zh: '编辑系列' }) }}
            </UIButton>
            <UIButton
              v-radar="{ name: 'export-button', desc: 'Click to export the series to a course series file' }"
              type="neutral"
              :disabled="localCopyIDs.size > 0"
              :title="
                localCopyIDs.size === 0
                  ? ''
                  : $t({ en: 'Clear preview copies before exporting.', zh: '请先清除预览副本，再导出系列。' })
              "
              @click="handleExport(courseSeries)"
            >
              {{ $t({ en: 'Export to file', zh: '导出到文件' }) }}
            </UIButton>
            <UIButton
              v-radar="{
                name: 'import-button',
                desc: 'Click to replace the courses with those of a course series file'
              }"
              type="neutral"
              @click="handleImport(courseSeries)"
            >
              <template #icon><UIIcon type="upload" /></template>
              {{ $t({ en: 'Import from file', zh: '从文件导入' }) }}
            </UIButton>
            <UIButton
              v-radar="{ name: 'delete-series-button', desc: 'Click to delete the series and its courses' }"
              type="red"
              @click="handleRemoveSeries(courseSeries)"
            >
              <template #icon><UIIcon type="trash" /></template>
              {{ $t({ en: 'Delete series', zh: '删除系列' }) }}
            </UIButton>
          </div>
        </div>
      </section>

      <section class="flex flex-col gap-4">
        <p v-if="localCopyIDs.size > 0" class="m-0 text-sm text-grey-700" role="status">
          {{
            $t({
              en: "Copies are previews and can't be edited. Leaving this page or refreshing data after course or series changes clears them. Reordering courses or changing units also clears them, even if saving fails.",
              zh: '副本仅供预览，无法编辑。离开页面，或课程、系列变更后刷新数据，都会清除副本。调整课程顺序或单元也会清除副本，即使保存失败。'
            })
          }}
          <UIButton type="neutral" size="small" @click="clearLocalCopies">{{
            $t({ en: 'Clear copies', zh: '清除副本' })
          }}</UIButton>
        </p>
        <header class="flex flex-wrap items-center gap-4">
          <h2 class="m-0 text-xl text-title">
            {{ $t({ en: `Courses (${courses.length})`, zh: `课程（${courses.length}）` }) }}
          </h2>
          <ListControls
            v-model:query="query"
            v-model:sort-by="sortBy"
            class="flex-1"
            :placeholder="$t({ en: 'Search courses', zh: '搜索课程' })"
          />
          <UIButton
            v-radar="{ name: 'add-unit-button', desc: 'Click to add a unit to the series' }"
            type="secondary"
            @click="handleAddUnit(courseSeries)"
          >
            <template #icon><UIIcon type="plus" /></template>
            {{ $t({ en: 'New unit', zh: '新建单元' }) }}
          </UIButton>
          <UIButton
            v-radar="{ name: 'create-course-button', desc: 'Click to create a course in the series' }"
            type="primary"
            @click="handleCreateCourse(courseSeries)"
          >
            <template #icon><UIIcon type="plus" /></template>
            {{ $t({ en: 'Create course', zh: '新建课程' }) }}
          </UIButton>
        </header>

        <UIEmpty v-if="courses.length === 0 && !isDivided" size="large">
          {{ $t({ en: 'No courses in this series yet', zh: '这个系列还没有课程' }) }}
        </UIEmpty>
        <UIEmpty v-else-if="shownCourses.length === 0 && (!isDivided || query !== '')" size="large">
          {{ $t({ en: 'No courses found', zh: '没有找到匹配的课程' }) }}
        </UIEmpty>
        <ListSections
          v-else-if="sortBy !== 'order'"
          :sections="sections"
          :index="sortBy === 'title' ? titleIndex : updatedAtIndex"
          :show-index="courses.length >= indexMinCourseCount"
        >
          <template #default="{ section }">
            <ul class="m-0 flex flex-wrap gap-5 p-0">
              <CourseItem
                v-for="course in section.items"
                :key="course.id"
                v-radar="{ name: 'course-item', desc: 'Click to edit the course', attrs: { name: course.title } }"
                :course="course"
                @click="handleOpenCourse(courseSeries, course)"
              >
                <CourseItemCornerMenu
                  :course="course"
                  :preview-only="isLocalCopy(course)"
                  :move-targets="getMoveTargets(course.id)"
                  :can-split="canSplitAt(course.id)"
                  @edit="handleOpenCourse(courseSeries, course)"
                  @open-editor="openInCourseEditor(courseSeries, course)"
                  @duplicate="handleDuplicateCourse(course)"
                  @split="handleSplitUnit(courseSeries, course)"
                  @move-to-unit="handleMoveCourseToUnit(courseSeries, course, $event)"
                  @remove="handleRemoveCourse(course)"
                />
              </CourseItem>
            </ul>
          </template>
        </ListSections>
        <ul
          v-else-if="isDivided"
          ref="unitListRef"
          v-radar="{
            name: 'unit-list',
            desc: 'The units of the series, each followed by its courses, which can be dragged to reorder them or to move them to another unit'
          }"
          class="m-0 flex flex-wrap gap-5 p-0"
        >
          <template
            v-for="item in shownUnitList"
            :key="item.type === 'unit' ? `unit:${units[item.unitIndex].id}` : item.course.id"
          >
            <UnitHeaderItem
              v-if="item.type === 'unit'"
              :unit-index="item.unitIndex"
              :title="units[item.unitIndex].title"
              :course-count="units[item.unitIndex].courseIDs.length"
              :can-move-up="item.unitIndex > 0"
              :can-move-down="item.unitIndex < units.length - 1"
              @create-course="handleCreateCourse(courseSeries, units[item.unitIndex].id)"
              @rename="handleRenameUnit(courseSeries, units[item.unitIndex].id)"
              @move-up="handleMoveUnit(courseSeries, item.unitIndex, -1)"
              @move-down="handleMoveUnit(courseSeries, item.unitIndex, 1)"
              @remove="handleRemoveUnit(courseSeries, units[item.unitIndex].id)"
            />
            <CourseItem
              v-else
              v-radar="{ name: 'course-item', desc: 'Click to edit the course', attrs: { name: item.course.title } }"
              :course="item.course"
              @click="handleOpenCourse(courseSeries, item.course)"
            >
              <CourseItemCornerMenu
                :course="item.course"
                :preview-only="isLocalCopy(item.course)"
                :move-targets="getMoveTargets(item.course.id)"
                :can-split="canSplitAt(item.course.id)"
                @edit="handleOpenCourse(courseSeries, item.course)"
                @open-editor="openInCourseEditor(courseSeries, item.course)"
                @duplicate="handleDuplicateCourse(item.course)"
                @split="handleSplitUnit(courseSeries, item.course)"
                @move-to-unit="handleMoveCourseToUnit(courseSeries, item.course, $event)"
                @remove="handleRemoveCourse(item.course)"
              />
            </CourseItem>
          </template>
        </ul>
        <ul
          v-else
          ref="listRef"
          v-radar="{ name: 'course-list', desc: 'The courses of the series, which can be dragged to reorder' }"
          class="m-0 flex flex-wrap gap-5 p-0"
        >
          <CourseItem
            v-for="course in shownCourses"
            :key="course.id"
            v-radar="{ name: 'course-item', desc: 'Click to edit the course', attrs: { name: course.title } }"
            :course="course"
            @click="handleOpenCourse(courseSeries, course)"
          >
            <CourseItemCornerMenu
              :course="course"
              :preview-only="isLocalCopy(course)"
              @edit="handleOpenCourse(courseSeries, course)"
              @open-editor="openInCourseEditor(courseSeries, course)"
              @duplicate="handleDuplicateCourse(course)"
              @remove="handleRemoveCourse(course)"
            />
          </CourseItem>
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
