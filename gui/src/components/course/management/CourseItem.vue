<script lang="ts" setup>
import type { CourseSeriesProject } from '@/apis/course-series'
import { useCourseThumbnailUrl } from '@/components/course/thumbnail'
import { UIImg } from '@/components/ui'

const props = defineProps<{
  course: CourseSeriesProject
}>()

const thumbnailUrl = useCourseThumbnailUrl(() => props.course.thumbnail)
</script>

<template>
  <li
    class="course-item relative box-border h-53.5 w-58 shrink-0 cursor-pointer overflow-hidden rounded-lg border-2 border-grey-300 transition-all duration-200 hover:-translate-y-0.5 hover:border-grey-400 hover:shadow-sm"
  >
    <UIImg class="h-full w-full" :src="thumbnailUrl" size="cover" />
    <div
      class="absolute bottom-0 w-full box-border overflow-hidden bg-grey-1000/30 px-4 text-lg/10 text-grey-100 text-ellipsis whitespace-nowrap"
      :title="course.displayName || course.name"
    >
      {{ course.displayName || course.name }}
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
