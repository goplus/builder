<script lang="ts" setup>
import { computed } from 'vue'

import type { Course } from '@/apis/course'
import { getCoursePageRoute } from '@/apps/xbuilder/router'
import { createFileWithUniversalUrl } from '@/models/common/cloud/file'
import stageBgUrl from '@/assets/images/stage-bg.svg'
import { UIImg } from '@/components/ui'
import { courseCardHeight } from '@/components/course/card-layout'
import { humanizeExactTime, humanizeTime, useAsyncComputed } from '@/utils/utils'

const props = defineProps<{
  course: Course
}>()

const thumbnailUrl = useAsyncComputed(async (onCleanup) => {
  const thumbnailUniversalUrl = props.course.thumbnail
  if (thumbnailUniversalUrl === '') return null
  const thumbnail = createFileWithUniversalUrl(thumbnailUniversalUrl)
  return thumbnail.url(onCleanup)
})

const updatedAtTitle = computed(() => {
  const exactTime = humanizeExactTime(props.course.updatedAt)
  return {
    en: `Last updated at ${exactTime.en}`,
    zh: `最后更新于 ${exactTime.zh}`
  }
})
</script>

<template>
  <li
    v-radar="{
      name: 'course-card',
      desc: 'Click to view the course',
      attrs: { name: props.course.title }
    }"
    class="w-58 overflow-hidden rounded-md border border-grey-400 transition-all duration-200 hover:cursor-pointer hover:shadow-sm"
    :style="{ height: `${courseCardHeight}px`, backgroundImage: `url(${stageBgUrl})` }"
  >
    <RouterLink :to="getCoursePageRoute(props.course.id)" class="no-underline">
      <div class="h-full w-full flex flex-col">
        <UIImg class="flex-auto" :src="thumbnailUrl" size="cover" />
        <div class="flex-none h-20 w-full overflow-hidden p-4 bg-grey-100">
          <div class="w-full overflow-hidden whitespace-nowrap text-lg text-title text-ellipsis" :title="course.title">
            {{ course.title }}
          </div>
          <div class="mt-1 inline-flex items-center gap-3 text-sm text-hint-2">
            <span>
              {{
                $t({
                  en: `${course.lessons.length} lesson${course.lessons.length === 1 ? '' : 's'}`,
                  zh: `${course.lessons.length} 节课`
                })
              }}
            </span>
            <span :title="$t(updatedAtTitle)">
              {{ $t(humanizeTime(course.updatedAt)) }}
            </span>
          </div>
        </div>
      </div>
    </RouterLink>
  </li>
</template>
