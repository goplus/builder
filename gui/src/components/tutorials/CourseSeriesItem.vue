<script lang="ts">
export const courseSeriesItemHeight = 254
</script>

<script lang="ts" setup>
import { computed } from 'vue'

import type { CourseSeries } from '@/apis/course-series'
import { getCourseSeriesPageRoute } from '@/apps/xbuilder/router'
import { useFileUrl } from '@/utils/file'
import { createFileWithUniversalUrl } from '@/models/common/cloud'
import stageBgUrl from '@/assets/images/stage-bg.svg'
import { UIImg } from '@/components/ui'
import { humanizeExactTime, humanizeTime } from '@/utils/utils'

const props = defineProps<{
  courseSeries: CourseSeries
}>()

const [thumbnailUrl] = useFileUrl(() => {
  const thumbnail = props.courseSeries.thumbnail
  return thumbnail == null || thumbnail === '' ? null : createFileWithUniversalUrl(thumbnail)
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
      desc: 'Click to view the course series',
      attrs: { name: props.courseSeries.title }
    }"
    class="w-58 overflow-hidden rounded-md border border-grey-400 transition-all duration-200 hover:cursor-pointer hover:shadow-sm"
    :style="{ height: `${courseSeriesItemHeight}px`, backgroundImage: `url(${stageBgUrl})` }"
  >
    <RouterLink :to="getCourseSeriesPageRoute(props.courseSeries.id)" class="no-underline">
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
                  en: `${courseSeries.courses.length} Total`,
                  zh: `${courseSeries.courses.length} 节课程`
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
