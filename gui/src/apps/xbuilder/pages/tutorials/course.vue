<script lang="ts">
import { onBeforeUnmount, onMounted, toValue, type WatchSource } from 'vue'
import { useRouter } from 'vue-router'
import type { Course } from '@/apis/course'
import { getCleanupSignal } from '@/utils/disposable'
import { untilNotNull } from '@/utils/utils'
import { findUnitIndexOfLesson, getCourseUnits } from '@/components/tutorials/units'
import { lessonListRowsPerPage } from '@/components/tutorials/PagedLessonList.vue'

/** On entry, locate the lesson from the hash in its unit or page, then clear the navigation hint. */
function useCourseHashNavigation(courseSource: WatchSource<Course | null>, numInRow: WatchSource<number>) {
  const router = useRouter()
  const signal = getCleanupSignal(onBeforeUnmount)
  onMounted(async () => {
    const hash = router.currentRoute.value.hash
    if (!hash.startsWith('#lesson-')) return
    const course = await untilNotNull(courseSource, signal)
    const lessonFullName = hash.slice('#lesson-'.length)
    const query = { ...router.currentRoute.value.query }
    if (course.lessons.includes(lessonFullName)) {
      delete query.unit
      delete query.p
      if (course.units.length > 0) {
        const index = findUnitIndexOfLesson(getCourseUnits(course), lessonFullName)
        if (index > 0) query.unit = String(index + 1)
      } else {
        const page =
          Math.floor(course.lessons.indexOf(lessonFullName) / (toValue(numInRow) * lessonListRowsPerPage)) + 1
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
import type { ProjectRecordData } from '@/apis/project'
import { createFileWithUniversalUrl } from '@/models/common/cloud/file'
import { useCourseWithLessons } from '@/stores/course'
import CenteredWrapper from '@/components/common/CenteredWrapper.vue'
import CommunityNavbar from '@/components/community/CommunityNavbar.vue'
import TextView from '@/components/community/TextView.vue'
import LessonItem from '@/components/tutorials/LessonItem.vue'
import { useTutorial } from '@/components/tutorials/tutorial'
import PagedLessonList from '@/components/tutorials/PagedLessonList.vue'
import UnitLessonList from '@/components/tutorials/UnitLessonList.vue'
import { UICard, UIError, UIImg, UILoading, useResponsive } from '@/components/ui'
import CommunityFooter from '@/components/community/footer/CommunityFooter.vue'
// TODO: Temporary background, replace with the latest assets
import stageBg from '@/assets/images/stage-bg.svg'

const props = defineProps<{
  courseIdInput: string
}>()

const tutorial = useTutorial()
const ensureSignedIn = useEnsureSignedIn()

const courseWithLessonsQuery = useCourseWithLessons(() => props.courseIdInput)

const {
  data: courseWithLessons,
  error: courseError,
  refetch: courseRefetch,
  isLoading: courseIsLoading
} = courseWithLessonsQuery
const course = computed(() => courseWithLessons.value?.course ?? null)
const lessons = computed(() => courseWithLessons.value?.lessons ?? [])

usePageTitle(() => {
  const parts = []
  if (course.value != null) {
    parts.push({ en: course.value.title, zh: course.value.title })
  }
  parts.push({ en: 'Tutorial Course', zh: '课程' })
  return parts
})

const thumbnailUrl = useAsyncComputed(async (onCleanup) => {
  const thumbnailUniversalUrl = course.value?.thumbnail
  if (thumbnailUniversalUrl == null || thumbnailUniversalUrl === '') return null
  const thumbnail = createFileWithUniversalUrl(thumbnailUniversalUrl)
  return thumbnail.url(onCleanup)
})

const isDesktopLarge = useResponsive('desktop-large')
const numInRow = computed(() => (isDesktopLarge.value ? 5 : 4))
useCourseHashNavigation(course, numInRow)

const { fn: handleLessonClick } = useMessageHandle(
  async (event: MouseEvent, lesson: ProjectRecordData, course: Course) => {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey) {
      return
    }

    event.preventDefault()
    const lessonIdentifier = { owner: lesson.owner, name: lesson.name, courseID: course.id }
    const destination = tutorial.getLessonStartRoute(lessonIdentifier)
    await ensureSignedIn({
      returnTo: destination,
      content: {
        en: 'Sign in to start this lesson.',
        zh: '登录后即可开始学习这节课。'
      }
    })
    return tutorial.startLesson(lessonIdentifier)
  },
  {
    en: 'Failed to start lesson',
    zh: '无法开始这节课'
  }
)
</script>

<template>
  <div class="h-full w-full flex flex-col overflow-y-auto bg-grey-300">
    <!-- TODO: Temporarily import the community component -->
    <CommunityNavbar />

    <CenteredWrapper size="medium" class="my-6 flex-[1_0_auto]">
      <UICard class="h-[145px] flex gap-10 bg-grey-100 p-5">
        <UILoading v-if="courseIsLoading" cover mask="solid" />
        <UIError v-else-if="courseError != null" :retry="courseRefetch">
          {{ $t(courseError.userMessage) }}
        </UIError>
        <div
          class="flex-none w-35 aspect-4/3 overflow-hidden rounded-sm"
          :style="{ backgroundImage: `url(${stageBg})` }"
        >
          <UIImg class="h-full w-full" :src="thumbnailUrl" size="cover" />
        </div>
        <div class="flex-auto flex flex-col gap-3 overflow-hidden">
          <template v-if="course != null">
            <h2 class="flex-none overflow-hidden whitespace-nowrap text-ellipsis text-2xl text-title">
              {{ course.title }}
            </h2>

            <div
              v-radar="{
                name: 'course-details',
                desc: 'Course description'
              }"
              class="flex-auto overflow-auto"
            >
              <TextView :text="course.description" :placeholder="$t({ en: 'No description yet', zh: '暂无描述' })" />
            </div>
          </template>
        </div>
      </UICard>

      <template v-if="course != null">
        <component
          :is="course.units.length > 0 ? UnitLessonList : PagedLessonList"
          class="mt-7"
          :course="course"
          :num-in-row="numInRow"
          :lessons="lessons"
        >
          <template #lesson="{ lesson }">
            <!-- a tag are used for: link preview on hover, context menu support, and better accessibility -->
            <a
              :href="tutorial.getLessonStartRoute({ owner: lesson.owner, name: lesson.name, courseID: course.id })"
              class="no-underline"
              @click="handleLessonClick($event, lesson, course)"
            >
              <LessonItem :lesson="lesson" />
            </a>
          </template>
        </component>
      </template>
    </CenteredWrapper>

    <CommunityFooter />
  </div>
</template>
