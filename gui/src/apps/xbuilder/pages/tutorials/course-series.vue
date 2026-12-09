<script lang="ts">
import { onBeforeUnmount, onMounted, toValue, type WatchSource } from 'vue'
import { useRouter } from 'vue-router'
import type { CourseSeries } from '@/apis/course-series'
import { getCleanupSignal } from '@/utils/disposable'
import { untilNotNull } from '@/utils/utils'
import { findUnitIndexOfCourse, getSeriesUnits } from '@/components/tutorials/units'
import { courseListRowsPerPage } from '@/components/tutorials/PagedCourseList.vue'

/** On entry, locate the course from the hash in its unit or page, then clear the navigation hint. */
function useCourseHashNavigation(courseSeries: WatchSource<CourseSeries | null>, numInRow: WatchSource<number>) {
  const router = useRouter()
  const signal = getCleanupSignal(onBeforeUnmount)
  onMounted(async () => {
    const hash = router.currentRoute.value.hash
    if (!hash.startsWith('#course-')) return
    const series = await untilNotNull(courseSeries, signal)
    const courseFullName = hash.slice('#course-'.length)
    const query = { ...router.currentRoute.value.query }
    if (series.courses.includes(courseFullName)) {
      delete query.unit
      delete query.p
      if (series.units.length > 0) {
        const index = findUnitIndexOfCourse(getSeriesUnits(series), courseFullName)
        if (index > 0) query.unit = String(index + 1)
      } else {
        const page =
          Math.floor(series.courses.indexOf(courseFullName) / (toValue(numInRow) * courseListRowsPerPage)) + 1
        if (page > 1) query.p = String(page)
      }
    }
    await router.replace({ query, hash: '' })
  })
}
</script>

<script setup lang="ts">
import { computed } from 'vue'

import { useEnsureSignedIn } from '@/utils/user'
import { useAsyncComputed, usePageTitle } from '@/utils/utils'
import { useMessageHandle } from '@/utils/exception'
import type { ProjectData } from '@/apis/project'
import { createFileWithUniversalUrl } from '@/models/common/cloud'
import { useSeriesWithCourses } from '@/stores/course-series'
import CenteredWrapper from '@/components/common/CenteredWrapper.vue'
import CommunityNavbar from '@/components/community/CommunityNavbar.vue'
import TextView from '@/components/community/TextView.vue'
import CourseItem from '@/components/tutorials/CourseItem.vue'
import { useTutorial } from '@/components/tutorials/tutorial'
import PagedCourseList from '@/components/tutorials/PagedCourseList.vue'
import UnitCourseList from '@/components/tutorials/UnitCourseList.vue'
import { UICard, UIError, UIImg, UILoading, useResponsive } from '@/components/ui'
import CommunityFooter from '@/components/community/footer/CommunityFooter.vue'
// TODO: Temporary background, replace with the latest assets
import stageBg from '@/assets/images/stage-bg.svg'

const props = defineProps<{
  courseSeriesIdInput: string
}>()

const tutorial = useTutorial()
const ensureSignedIn = useEnsureSignedIn()

const seriesWithCoursesQuery = useSeriesWithCourses(() => props.courseSeriesIdInput)

const {
  data: seriesWithCourses,
  error: courseSeriesError,
  refetch: courseSeriesRefetch,
  isLoading: courseSeriesIsLoading
} = seriesWithCoursesQuery
const courseSeries = computed(() => seriesWithCourses.value?.series ?? null)
const courses = computed(() => seriesWithCourses.value?.courses ?? [])

usePageTitle(() => {
  const parts = []
  if (courseSeries.value != null) {
    parts.push({ en: courseSeries.value.title, zh: courseSeries.value.title })
  }
  parts.push({ en: 'Course Series', zh: '课程系列' })
  return parts
})

const thumbnailUrl = useAsyncComputed(async (onCleanup) => {
  const thumbnailUniversalUrl = courseSeries.value?.thumbnail
  if (thumbnailUniversalUrl == null || thumbnailUniversalUrl === '') return null
  const thumbnail = createFileWithUniversalUrl(thumbnailUniversalUrl)
  return thumbnail.url(onCleanup)
})

const isDesktopLarge = useResponsive('desktop-large')
const numInRow = computed(() => (isDesktopLarge.value ? 5 : 4))
useCourseHashNavigation(courseSeries, numInRow)

const { fn: handleCourseClick } = useMessageHandle(
  async (event: MouseEvent, course: ProjectData, courseSeries: CourseSeries) => {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey) {
      return
    }

    event.preventDefault()
    const courseIdentifier = { owner: course.owner, name: course.name, seriesID: courseSeries.id }
    const destination = tutorial.getCourseStartRoute(courseIdentifier)
    await ensureSignedIn({
      returnTo: destination,
      content: {
        en: 'Sign in to start learning this course.',
        zh: '登录后即可开始学习这节课程。'
      }
    })
    return tutorial.startCourse(courseIdentifier)
  },
  {
    en: 'Failed to start course',
    zh: '开始课程失败'
  }
)
</script>

<template>
  <div class="h-full w-full flex flex-col overflow-y-auto bg-grey-300">
    <!-- TODO: Temporarily import the community component -->
    <CommunityNavbar />

    <CenteredWrapper size="medium" class="my-6 flex-[1_0_auto]">
      <UICard class="h-[145px] flex gap-10 bg-grey-100 p-5">
        <UILoading v-if="courseSeriesIsLoading" cover mask="solid" />
        <UIError v-else-if="courseSeriesError != null" :retry="courseSeriesRefetch">
          {{ $t(courseSeriesError.userMessage) }}
        </UIError>
        <div
          class="flex-none w-35 aspect-4/3 overflow-hidden rounded-sm"
          :style="{ backgroundImage: `url(${stageBg})` }"
        >
          <UIImg class="h-full w-full" :src="thumbnailUrl" size="cover" />
        </div>
        <div class="flex-auto flex flex-col gap-3 overflow-hidden">
          <template v-if="courseSeries != null">
            <h2 class="flex-none overflow-hidden whitespace-nowrap text-ellipsis text-2xl text-title">
              {{ courseSeries.title }}
            </h2>

            <div
              v-radar="{
                name: 'course-series-details',
                desc: 'Course series description'
              }"
              class="flex-auto overflow-auto"
            >
              <TextView
                :text="courseSeries.description"
                :placeholder="$t({ en: 'No description yet', zh: '暂无描述' })"
              />
            </div>
          </template>
        </div>
      </UICard>

      <template v-if="courseSeries != null">
        <component
          :is="courseSeries.units.length > 0 ? UnitCourseList : PagedCourseList"
          class="mt-7"
          :course-series="courseSeries"
          :num-in-row="numInRow"
          :courses="courses"
        >
          <template #course="{ course }">
            <!-- a tag are used for: link preview on hover, context menu support, and better accessibility -->
            <a
              :href="
                tutorial.getCourseStartRoute({ owner: course.owner, name: course.name, seriesID: courseSeries.id })
              "
              class="no-underline"
              @click="handleCourseClick($event, course, courseSeries)"
            >
              <CourseItem :course="course" />
            </a>
          </template>
        </component>
      </template>
    </CenteredWrapper>

    <CommunityFooter />
  </div>
</template>
