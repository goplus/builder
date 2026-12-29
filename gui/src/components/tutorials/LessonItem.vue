<script lang="ts" setup>
import type { ProjectRecordData } from '@/apis/project'
import { createFileWithUniversalUrl } from '@/models/common/cloud/file'
import { useAsyncComputed } from '@/utils/utils'
import { UIImg } from '@/components/ui'
import stageBgUrl from '@/assets/images/stage-bg.svg'
import { lessonItemHeight } from '@/components/course/card-layout'

const props = defineProps<{
  lesson: ProjectRecordData
}>()

const thumbnailUrl = useAsyncComputed(async (onCleanup) => {
  const thumbnailUniversalUrl = props.lesson.thumbnail
  if (thumbnailUniversalUrl === '') return null
  const thumbnail = createFileWithUniversalUrl(thumbnailUniversalUrl)
  return thumbnail.url(onCleanup)
})
</script>

<template>
  <li
    v-radar="{ name: 'lesson-item', desc: 'Start this lesson', attrs: { name: props.lesson.displayName } }"
    class="group w-58 overflow-hidden rounded-md border border-grey-400 transition-all duration-200 hover:cursor-pointer hover:shadow-sm flex flex-col"
    :style="{ height: `${lessonItemHeight}px`, backgroundImage: `url(${stageBgUrl})` }"
  >
    <UIImg class="flex-auto w-full" :src="thumbnailUrl" size="cover" />

    <div class="relative h-14 w-full flex-none">
      <div class="absolute bottom-0 w-full bg-grey-100 p-4 text-lg text-title">
        <div
          class="overflow-hidden whitespace-nowrap text-ellipsis group-hover:whitespace-normal group-hover:line-clamp-2"
          :title="lesson.displayName"
        >
          {{ lesson.displayName }}
        </div>
      </div>
    </div>
  </li>
</template>
