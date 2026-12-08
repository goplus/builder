<script lang="ts" setup>
import { computed } from 'vue'

import type { TutorialCourse } from '@/apis/course-series'
import { getTutorialCoursePageRoute } from '@/apps/xbuilder/router'
import { createFileWithUniversalUrl } from '@/models/common/cloud'
import stageBgUrl from '@/assets/images/stage-bg.svg'
import { UIImg } from '@/components/ui'
import { courseSeriesItemHeight } from '@/components/course/card-layout'
import { humanizeExactTime, humanizeTime, useAsyncComputed } from '@/utils/utils'

const props = defineProps<{
  courseSeries: TutorialCourse
}>()

const thumbnailUrl = useAsyncComputed(async (onCleanup) => {
  const thumbnailUniversalUrl = props.courseSeries.thumbnail
  if (thumbnailUniversalUrl === '') return null
  const thumbnail = createFileWithUniversalUrl(thumbnailUniversalUrl)
  return thumbnail.url(onCleanup)
})

const updatedAtTitle = computed(() => {
  const exactTime = humanizeExactTime(props.courseSeries.updatedAt)
  return {
    en: `Last updated at ${exactTime.en}`,
    zh: `最后更新于 ${exactTime.zh}`
  }
})
</script>

<template>
  <li
    v-radar="{
      name: 'course-series-item',
      desc: 'Click to view the course',
      attrs: { name: props.courseSeries.title }
    }"
    class="w-58 overflow-hidden rounded-md border border-grey-400 transition-all duration-200 hover:cursor-pointer hover:shadow-sm"
    :style="{ height: `${courseSeriesItemHeight}px`, backgroundImage: `url(${stageBgUrl})` }"
  >
    <RouterLink :to="getTutorialCoursePageRoute(props.courseSeries.id)" class="no-underline">
      <div class="h-full w-full flex flex-col">
        <UIImg class="flex-auto" :src="thumbnailUrl" size="cover" />
        <div class="flex-none h-20 w-full overflow-hidden p-4 bg-grey-100">
          <div
            class="w-full overflow-hidden whitespace-nowrap text-lg text-title text-ellipsis"
            :title="courseSeries.title"
          >
            {{ courseSeries.title }}
          </div>
          <div class="mt-1 inline-flex items-center gap-3 text-sm text-hint-2">
            <span>
              {{
                $t({
                  en: `${courseSeries.courses.length} lesson${courseSeries.courses.length === 1 ? '' : 's'}`,
                  zh: `${courseSeries.courses.length} 节课`
                })
              }}
            </span>
            <span :title="$t(updatedAtTitle)">
              {{ $t(humanizeTime(courseSeries.updatedAt)) }}
            </span>
          </div>
        </div>
      </div>
    </RouterLink>
  </li>
</template>
