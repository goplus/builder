<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from '@/utils/i18n'
import { DefaultException, useMessageHandle } from '@/utils/exception'
import { useQuery } from '@/utils/query'
import { usePageTitle } from '@/utils/utils'
import { useDragSortable } from '@/utils/drag-and-drop'
import type { CourseKind } from '@/apis/course'
import { listSignedInUserCourses, type Course } from '@/apis/course'
import { useSignedIn } from '@/stores/user'
import { useLessonChangesInCourse, useDeleteCourse, useUpdateCourse } from '@/stores/course'
import {
  UIButton,
  UIEmpty,
  UIIcon,
  UITabRadio,
  UITabRadioGroup,
  useConfirmDialog,
  useMessage,
  useModal
} from '@/components/ui'
import ListResultWrapper from '@/components/common/ListResultWrapper.vue'
import CourseItem from '@/components/course/management/CourseItem.vue'
import CourseItemCornerMenu from '@/components/course/management/CourseItemCornerMenu.vue'
import CourseDrawer from '@/components/course/management/CourseDrawer.vue'
import { useCourseFileActions } from '@/components/course/management/course-file-actions'
import { usePageModals } from '@/components/course/management/page-modals'
import { deleteCourseWithLessons } from '@/components/course/management/course-deletion'
import {
  createCourseOrderWriter,
  getNextCourseOrder,
  planCourseOrder
} from '@/components/course/management/course-order'
import ListControls from '@/components/course/management/ListControls.vue'
import ListSections from '@/components/course/management/ListSections.vue'
import {
  matchesQuery,
  sectionByTitle,
  sectionByUpdatedAt,
  titleIndex,
  updatedAtIndex
} from '@/components/course/management/list-view'
import { useListViewQuery } from '@/components/course/management/list-view-query'
import { getCourseManagementRoute, getUserPageRoute } from '@/apps/xbuilder/router'

usePageTitle({ en: 'Course management', zh: '课程管理' })

const signedIn = useSignedIn()
const i18n = useI18n()
const m = useMessage()
const confirm = useConfirmDialog()
const route = useRoute()
const router = useRouter()
const updateCourse = useUpdateCourse()
const { invalidateLessons } = useLessonChangesInCourse()
const deleteCourse = useDeleteCourse()
const fileActions = useCourseFileActions()
const invokeCourseDrawer = useModal(CourseDrawer)
const { keepPageFor } = usePageModals()

// Written like the search and the sort, replacing the history entry instead of adding one.
const kindFilter = computed<'all' | CourseKind>({
  get() {
    const kind = route.query.kind
    return kind === 'guided' || kind === 'playground' ? kind : 'all'
  },
  set(kind) {
    router.replace({ query: { ...route.query, kind: kind === 'all' ? undefined : kind } })
  }
})

function handleKindFilterUpdate(value: string) {
  if (value === 'all' || value === 'guided' || value === 'playground') kindFilter.value = value
}

/** Every course of the author, in the order learners see them. */
async function listAllCourses(signal: AbortSignal) {
  const all: Course[] = []
  for (let pageIndex = 1; ; pageIndex++) {
    const { data, total } = await listSignedInUserCourses(
      { pageIndex, pageSize: 100, orderBy: 'order', sortOrder: 'asc' },
      signal
    )
    all.push(...data)
    if (data.length === 0 || all.length >= total) return all
  }
}

const courseQueryRet = useQuery({
  queryFn: (ctx) => listAllCourses(ctx.signal),
  failureSummaryMessage: {
    en: 'Failed to load course',
    zh: '加载课程失败'
  }
})

/** The course as shown, which a drag reorders before the server has the new order. */
const allCourses = shallowRef<Course[]>([])
watch(courseQueryRet.data, (data) => (allCourses.value = data ?? []), { immediate: true })

// A new course goes after the others, which have to be known first.
const canAddCourse = computed(() => courseQueryRet.data.value != null)

const { query, sortBy } = useListViewQuery()

const shownCourses = computed(() => {
  const kind = kindFilter.value
  return allCourses.value.filter(
    (course) =>
      (kind === 'all' || course.kind === kind) && matchesQuery([course.title, course.description], query.value)
  )
})

const sections = computed(() => {
  if (sortBy.value === 'title') return sectionByTitle(shownCourses.value, (course) => course.title)
  if (sortBy.value === 'updatedAt') return sectionByUpdatedAt(shownCourses.value, (course) => course.updatedAt)
  return []
})

const listRef = ref<HTMLElement>()
// TODO: Reorder in one request once the backend offers one. Until then each course is updated on its own, a few at a
// time with the rest queued, and a failure leaves the others updated.
const writeCourseOrder = createCourseOrderWriter((id, order) => updateCourse(id, { order }), 5)

const handleSorted = useMessageHandle(
  async (oldIndex: number, newIndex: number) => {
    const reordered = [...shownCourses.value]
    const [moved] = reordered.splice(oldIndex, 1)
    reordered.splice(newIndex, 0, moved)
    const { courses, updates } = planCourseOrder(allCourses.value, reordered)
    allCourses.value = courses
    const results = await writeCourseOrder(updates)
    if (results.some((result) => result.status === 'rejected')) {
      courseQueryRet.refetch()
      throw new DefaultException({
        en: 'Some courses could not be moved; the order shown is the one saved.',
        zh: '部分课程没能调整位置，现在显示的是已保存的顺序。'
      })
    }
  },
  { en: 'Failed to reorder courses', zh: '调整课程顺序失败' }
).fn

useDragSortable(shownCourses, listRef, {
  ghostClass: 'sortable-ghost-item',
  onSorted: handleSorted
})

function handleOpen(course: Course) {
  router.push(getCourseManagementRoute(course.id))
}

const handleCreate = useMessageHandle(async () => {
  const kind = kindFilter.value === 'all' ? 'guided' : kindFilter.value
  const created = await keepPageFor(
    invokeCourseDrawer({ course: null, kind, order: getNextCourseOrder(allCourses.value) })
  )
  // Courses are created in their course, so the new course is opened for them.
  await router.push(getCourseManagementRoute(created.id))
}).fn

const handleEdit = useMessageHandle(async (course: Course) => {
  await keepPageFor(invokeCourseDrawer({ course, kind: course.kind, order: course.order }))
  courseQueryRet.refetch()
}).fn

const handleImport = useMessageHandle(async () => {
  try {
    await keepPageFor(fileActions.importAsNewCourse(getNextCourseOrder(allCourses.value)))
  } finally {
    // A cancelled or failed import may have left something its undoing could not.
    courseQueryRet.refetch()
  }
}).fn

const handleRemove = useMessageHandle(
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
    } catch (error) {
      invalidateLessons()
      throw error
    } finally {
      courseQueryRet.refetch()
    }
  },
  { en: 'Failed to delete course', zh: '删除课程失败' }
).fn
</script>

<template>
  <div class="flex flex-col gap-6">
    <header class="flex flex-wrap items-center gap-4">
      <div class="mr-auto flex items-center gap-4">
        <h1 class="m-0 text-2xl text-title">{{ $t({ en: 'Course management', zh: '课程管理' }) }}</h1>
        <RouterLink
          v-if="signedIn.user != null"
          v-radar="{ name: 'my-lessons-link', desc: 'Manage all your lessons, including those outside courses' }"
          class="text-primary-main hover:underline"
          :to="getUserPageRoute(signedIn.user.username, 'lessons')"
        >
          {{ $t({ en: 'My lessons', zh: '我的课' }) }}
        </RouterLink>
      </div>
      <UITabRadioGroup
        v-radar="{ name: 'kind-filter', desc: 'Filter courses by kind' }"
        class="w-60"
        :value="kindFilter"
        @update:value="handleKindFilterUpdate"
      >
        <UITabRadio value="all">{{ $t({ en: 'All', zh: '全部' }) }}</UITabRadio>
        <UITabRadio value="guided">{{ $t({ en: 'Guided', zh: '引导式' }) }}</UITabRadio>
        <UITabRadio value="playground">{{ $t({ en: 'Playground', zh: '目标式' }) }}</UITabRadio>
      </UITabRadioGroup>
      <UIButton
        v-radar="{ name: 'import-button', desc: 'Click to create a course from a course file' }"
        type="neutral"
        :disabled="!canAddCourse"
        @click="handleImport"
      >
        <template #icon><UIIcon type="upload" /></template>
        {{ $t({ en: 'Import from file', zh: '从文件导入' }) }}
      </UIButton>
      <UIButton
        v-radar="{ name: 'create-button', desc: 'Click to create a course' }"
        type="primary"
        :disabled="!canAddCourse"
        @click="handleCreate"
      >
        <template #icon><UIIcon type="plus" /></template>
        {{ $t({ en: 'Create course', zh: '新建课程' }) }}
      </UIButton>
    </header>

    <ListControls
      v-model:query="query"
      v-model:sort-by="sortBy"
      :placeholder="$t({ en: 'Search courses', zh: '搜索课程' })"
    />

    <ListResultWrapper :query-ret="courseQueryRet" :height="400">
      <template #empty>
        <UIEmpty size="large">{{ $t({ en: 'No courses yet', zh: '还没有课程' }) }}</UIEmpty>
      </template>
      <UIEmpty v-if="shownCourses.length === 0" size="large">
        {{
          query.trim() !== ''
            ? $t({ en: 'No courses found', zh: '没有找到相关的课程' })
            : $t({ en: 'No courses of this kind', zh: '没有这种类型的课程' })
        }}
      </UIEmpty>
      <ListSections
        v-else-if="sortBy !== 'order'"
        :sections="sections"
        :index="sortBy === 'title' ? titleIndex : updatedAtIndex"
        show-index
      >
        <template #default="{ section }">
          <ul class="m-0 flex flex-wrap gap-5 p-0">
            <CourseItem
              v-for="course in section.items"
              :key="course.id"
              v-radar="{
                name: 'course-card',
                desc: 'Click to open the course',
                attrs: { name: course.title }
              }"
              :course="course"
              @click="handleOpen(course)"
            >
              <CourseItemCornerMenu :course="course" @edit="handleEdit(course)" @remove="handleRemove(course)" />
            </CourseItem>
          </ul>
        </template>
      </ListSections>
      <ul
        v-else
        ref="listRef"
        v-radar="{ name: 'course-list', desc: 'Courses, which can be dragged to reorder' }"
        class="m-0 flex flex-wrap gap-5 p-0"
      >
        <CourseItem
          v-for="course in shownCourses"
          :key="course.id"
          v-radar="{
            name: 'course-card',
            desc: 'Click to open the course',
            attrs: { name: course.title }
          }"
          :course="course"
          @click="handleOpen(course)"
        >
          <CourseItemCornerMenu :course="course" @edit="handleEdit(course)" @remove="handleRemove(course)" />
        </CourseItem>
      </ul>
    </ListResultWrapper>
  </div>
</template>

<style scoped>
ul :deep(.sortable-ghost-item) {
  opacity: 0.4;
}
</style>
