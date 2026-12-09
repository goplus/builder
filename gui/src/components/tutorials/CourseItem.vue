<script lang="ts" setup>
import type { ProjectData } from '@/apis/project'
import { createFileWithUniversalUrl } from '@/models/common/cloud'
import { useAsyncComputed } from '@/utils/utils'
import { UIImg } from '@/components/ui'
import stageBgUrl from '@/assets/images/stage-bg.svg'
import { courseItemHeight } from '@/components/course/card-layout'

const props = defineProps<{
  course: ProjectData
}>()

const thumbnailUrl = useAsyncComputed(async (onCleanup) => {
  const thumbnailUniversalUrl = props.course.thumbnail
  if (thumbnailUniversalUrl === '') return null
  const thumbnail = createFileWithUniversalUrl(thumbnailUniversalUrl)
  return thumbnail.url(onCleanup)
})
</script>

<template>
  <li
    v-radar="{ name: 'course-item', desc: 'Click to start the course', attrs: { name: props.course.displayName } }"
    class="group w-58 overflow-hidden rounded-md border border-grey-400 transition-all duration-200 hover:cursor-pointer hover:shadow-sm flex flex-col"
    :style="{ height: `${courseItemHeight}px`, backgroundImage: `url(${stageBgUrl})` }"
  >
    <UIImg class="flex-auto w-full" :src="thumbnailUrl" size="cover" />

    <div class="relative h-14 w-full flex-none">
      <div class="absolute bottom-0 w-full bg-grey-100 p-4 text-lg text-title">
        <div
          class="overflow-hidden whitespace-nowrap text-ellipsis group-hover:whitespace-normal group-hover:line-clamp-2"
          :title="course.displayName"
        >
          {{ course.displayName }}
        </div>
      </div>
    </div>
  </li>
</template>
