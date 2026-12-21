<template>
  <div class="bg-grey-300 h-full w-full flex flex-col overflow-y-auto">
    <!-- TODO: Temporarily import the community component -->
    <CommunityNavbar />

    <TutorialsBanner />

    <CenteredWrapper
      v-radar="{ name: 'course-list', desc: 'Scroll to view the courses' }"
      class="mt-10 mb-15 flex-1 flex flex-col items-center"
      :style="{ '--num-in-row': numInRow }"
    >
      <div class="w-full mb-5 text-2xl text-title">{{ $t({ en: 'All Tutorials', zh: '所有教程' }) }}</div>
      <ListResultWrapper :query-ret="courseQuery" :height="height">
        <template #empty>
          <UIEmpty size="extra-large">
            {{ $t({ en: 'No courses available', zh: '没有可用的课程' }) }}
          </UIEmpty>
        </template>
        <template #default="{ data }">
          <ul class="grid grid-cols-[repeat(var(--num-in-row),minmax(0,1fr))] gap-5">
            <CourseItem v-for="course in data.data" :key="course.id" :course="course" />
          </ul>
        </template>
      </ListResultWrapper>

      <UIPagination v-show="pageTotal > 1" v-model:current="page" class="mt-9 self-center" :total="pageTotal" />
    </CenteredWrapper>

    <CommunityFooter />
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import { useQuery } from '@/utils/query'
import { usePageTitle } from '@/utils/utils'

import { listCourses } from '@/apis/course'

import { UIEmpty, UIPagination, useResponsive } from '@/components/ui'
import CommunityNavbar from '@/components/community/CommunityNavbar.vue'
import CourseItem from '@/components/tutorials/CourseItem.vue'
import { courseCardHeight } from '@/components/course/card-layout'
import CenteredWrapper from '@/components/common/CenteredWrapper.vue'
import ListResultWrapper from '@/components/common/ListResultWrapper.vue'
import CommunityFooter from '@/components/community/footer/CommunityFooter.vue'
import TutorialsBanner from '@/components/tutorials/TutorialsBanner.vue'
import { useRouteQueryParamInt } from '@/utils/route'

usePageTitle({
  en: 'Tutorials',
  zh: '教程'
})

const numInColumn = 4
const courseCardPadding = 16
const height = numInColumn * (courseCardHeight + courseCardPadding) - courseCardPadding

const page = useRouteQueryParamInt('p', 1)
const isDesktopLarge = useResponsive('desktop-large')
const numInRow = computed(() => (isDesktopLarge.value ? 5 : 4))
const pageSize = computed(() => numInRow.value * numInColumn)
const pageTotal = computed(() => Math.ceil((courseQuery.data.value?.total ?? 0) / pageSize.value))

const courseQuery = useQuery({
  queryFn: (ctx) =>
    listCourses(
      {
        pageIndex: page.value,
        pageSize: pageSize.value,
        orderBy: 'order',
        sortOrder: 'asc'
      },
      ctx.signal
    ),
  failureSummaryMessage: {
    en: 'Failed to load course',
    zh: '加载课程失败'
  }
})
</script>
