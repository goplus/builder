<template>
  <div class="bg-grey-300 h-full w-full flex flex-col overflow-y-auto">
    <!-- TODO: Temporarily import the community component -->
    <CommunityNavbar />

    <TutorialsBanner />

    <CenteredWrapper
      v-radar="{ name: 'course-series-list', desc: 'Scroll to view the course series' }"
      class="mt-10 mb-15 flex-1 flex flex-col items-center"
      :style="{ '--num-in-row': numInRow }"
    >
      <div class="w-full mb-5 text-2xl text-title">{{ $t({ en: 'All Tutorials', zh: '所有教程' }) }}</div>
      <ListResultWrapper :query-ret="courseSeriesQuery" :height="height">
        <template #empty>
          <UIEmpty size="extra-large">
            {{ $t({ en: 'No course series available', zh: '没有可用的课程系列' }) }}
          </UIEmpty>
        </template>
        <template #default="{ data }">
          <ul class="grid grid-cols-[repeat(var(--num-in-row),minmax(0,1fr))] gap-5">
            <CourseSeriesItem v-for="courseSeries in data.data" :key="courseSeries.id" :course-series="courseSeries" />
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

import { listCourseSeries } from '@/apis/course-series'
import { useSignedIn } from '@/stores/user'

import { UIEmpty, UIPagination, useResponsive } from '@/components/ui'
import CommunityNavbar from '@/components/community/CommunityNavbar.vue'
import CourseSeriesItem, { courseSeriesItemHeight } from '@/components/tutorials/CourseSeriesItem.vue'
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
const courseSeriesPadding = 16
const height = numInColumn * (courseSeriesItemHeight + courseSeriesPadding) - courseSeriesPadding

const signedIn = useSignedIn()
const page = useRouteQueryParamInt('p', 1)
const isDesktopLarge = useResponsive('desktop-large')
const numInRow = computed(() => (isDesktopLarge.value ? 5 : 4))
const pageSize = computed(() => numInRow.value * numInColumn)
const pageTotal = computed(() => Math.ceil((courseSeriesQuery.data.value?.total ?? 0) / pageSize.value))

const courseSeriesQuery = useQuery({
  queryKey: () => [page.value, pageSize.value, signedIn.username],
  queryFn: (ctx) =>
    listCourseSeries(
      {
        pageIndex: page.value,
        pageSize: pageSize.value,
        orderBy: 'order',
        sortOrder: 'asc'
      },
      ctx.signal
    ),
  failureSummaryMessage: {
    en: 'Failed to load course series',
    zh: '加载课程系列失败'
  }
})
</script>
