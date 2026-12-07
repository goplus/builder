<script lang="ts" setup>
import type { CourseSeries } from '@/apis/course-series'
import { useAsyncComputed } from '@/utils/utils'
import { createFileWithUniversalUrl } from '@/models/common/cloud'
import stageBgUrl from '@/assets/images/stage-bg.svg'
import { UIImg, UITag } from '@/components/ui'
import { courseSeriesItemHeight } from '@/components/tutorials/CourseSeriesItem.vue'
import { courseKindNames } from './kind'

const props = defineProps<{
  courseSeries: CourseSeries
}>()

const thumbnailUrl = useAsyncComputed(async (onCleanup) => {
  if (props.courseSeries.thumbnail === '') return null
  const file = createFileWithUniversalUrl(props.courseSeries.thumbnail)
  return file.url(onCleanup)
})
</script>

<template>
  <li
    class="course-series-item relative flex w-58 flex-col overflow-hidden rounded-md border border-grey-400 cursor-pointer transition-shadow duration-200 hover:shadow-sm"
    :style="{ height: `${courseSeriesItemHeight}px`, backgroundImage: `url(${stageBgUrl})` }"
  >
    <UIImg class="flex-auto w-full" :src="thumbnailUrl" size="cover" />
    <UITag
      class="absolute top-3 left-3 bg-grey-100"
      :color="courseSeries.kind === 'playground' ? 'primary' : 'default'"
    >
      {{ $t(courseKindNames[courseSeries.kind]) }}
    </UITag>
    <div class="h-20 w-full flex-none overflow-hidden bg-grey-100 p-4">
      <h3
        class="m-0 w-full overflow-hidden whitespace-nowrap text-lg text-title text-ellipsis"
        :title="courseSeries.title"
      >
        {{ courseSeries.title }}
      </h3>
      <div class="mt-1 text-sm text-hint-2">
        {{
          $t({
            en: `${courseSeries.courseIDs.length} course${courseSeries.courseIDs.length !== 1 ? 's' : ''}`,
            zh: `${courseSeries.courseIDs.length} 个课程`
          })
        }}
      </div>
    </div>

    <div class="action-section absolute top-2 right-2">
      <slot />
    </div>
  </li>
</template>

<style scoped>
.action-section :deep(.corner-menu) {
  visibility: hidden;
  opacity: 0;
  transition: 0.1s;
}

.course-series-item:hover .action-section :deep(.corner-menu) {
  visibility: visible;
  opacity: 1;
}
</style>
