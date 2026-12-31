<script lang="ts" setup>
import type { Course } from '@/apis/course'
import { useAsyncComputed } from '@/utils/utils'
import { createFileWithUniversalUrl } from '@/models/common/cloud/file'
import stageBgUrl from '@/assets/images/stage-bg.svg'
import { UIImg, UITag } from '@/components/ui'
import { courseCardHeight } from '@/components/course/card-layout'
import { courseKindNames } from './kind'

const props = defineProps<{
  course: Course
}>()

const thumbnailUrl = useAsyncComputed(async (onCleanup) => {
  if (props.course.thumbnail === '') return null
  const file = createFileWithUniversalUrl(props.course.thumbnail)
  return file.url(onCleanup)
})
</script>

<template>
  <li
    class="course-card relative flex w-58 flex-col overflow-hidden rounded-md border border-grey-400 cursor-pointer transition-shadow duration-200 hover:shadow-sm"
    :style="{ height: `${courseCardHeight}px`, backgroundImage: `url(${stageBgUrl})` }"
  >
    <UIImg class="flex-auto w-full" :src="thumbnailUrl" size="cover" />
    <UITag class="absolute top-3 left-3 bg-grey-100" :color="course.kind === 'playground' ? 'primary' : 'default'">
      {{ $t(courseKindNames[course.kind]) }}
    </UITag>
    <div class="h-20 w-full flex-none overflow-hidden bg-grey-100 p-4">
      <h3 class="m-0 w-full overflow-hidden whitespace-nowrap text-lg text-title text-ellipsis" :title="course.title">
        {{ course.title }}
      </h3>
      <div class="mt-1 text-sm text-hint-2">
        {{
          $t({
            en: `${course.lessons.length} lesson${course.lessons.length !== 1 ? 's' : ''}`,
            zh: `${course.lessons.length} 节课`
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

.course-card:hover .action-section :deep(.corner-menu) {
  visibility: visible;
  opacity: 1;
}
</style>
