<script lang="ts" setup>
import type { ProjectData } from '@/apis/project'
import { useAsyncComputed } from '@/utils/utils'
import { createFileWithUniversalUrl } from '@/models/common/cloud'
import stageBgUrl from '@/assets/images/stage-bg.svg'
import { UIImg } from '@/components/ui'
import { courseItemHeight } from '@/components/course/card-layout'

const props = defineProps<{
  course: ProjectData
}>()

const thumbnailUrl = useAsyncComputed(async (onCleanup) => {
  const thumbnail = props.course.thumbnail
  if (thumbnail == null || thumbnail === '') return null
  const file = createFileWithUniversalUrl(thumbnail)
  return file.url(onCleanup)
})
</script>

<template>
  <li
    class="course-item group relative w-58 flex-none flex flex-col overflow-hidden rounded-md border border-grey-400 cursor-pointer transition-shadow duration-200 hover:shadow-sm"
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

.course-item:hover .action-section :deep(.corner-menu) {
  visibility: visible;
  opacity: 1;
}
</style>
