<script lang="ts" setup>
import { computed } from 'vue'
import { useI18n } from '@/utils/i18n'
import { useAsyncComputed } from '@/utils/utils'
import { Visibility, type ProjectData } from '@/apis/project'
import { createFileWithUniversalUrl } from '@/models/common/cloud'
import stageBgUrl from '@/assets/images/stage-bg.svg'
import { UIIcon, UIImg } from '@/components/ui'
import { lessonItemHeight } from '@/components/course/card-layout'

const props = defineProps<{
  lesson: ProjectData
}>()

const { t } = useI18n()
const isPublic = computed(() => props.lesson.visibility === Visibility.Public)
const visibilityLabel = computed(() => t(isPublic.value ? { en: 'Public', zh: '公开' } : { en: 'Private', zh: '私有' }))

const thumbnailUrl = useAsyncComputed(async (onCleanup) => {
  const thumbnail = props.lesson.thumbnail
  if (thumbnail == null || thumbnail === '') return null
  const file = createFileWithUniversalUrl(thumbnail)
  return file.url(onCleanup)
})
</script>

<template>
  <li
    class="lesson-item group relative w-58 flex-none flex flex-col overflow-hidden rounded-md border border-grey-400 cursor-pointer transition-shadow duration-200 hover:shadow-sm"
    :style="{ height: `${lessonItemHeight}px`, backgroundImage: `url(${stageBgUrl})` }"
  >
    <UIImg class="flex-auto w-full" :src="thumbnailUrl" size="cover" />
    <div class="relative h-14 w-full flex-none">
      <div class="absolute bottom-0 flex w-full items-center gap-1 bg-grey-100 p-4 text-lg text-title">
        <div
          class="min-w-0 overflow-hidden whitespace-nowrap text-ellipsis group-hover:whitespace-normal group-hover:line-clamp-2"
          :title="lesson.displayName"
        >
          {{ lesson.displayName }}
        </div>
        <UIIcon
          :type="isPublic ? 'statePublic' : 'statePrivate'"
          class="shrink-0 rounded-full p-0.5 text-white"
          :class="isPublic ? 'bg-blue-main' : 'bg-yellow-main'"
          role="img"
          :aria-label="visibilityLabel"
          :title="visibilityLabel"
        />
      </div>
    </div>
    <slot name="footer" />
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

.lesson-item:hover .action-section :deep(.corner-menu) {
  visibility: visible;
  opacity: 1;
}
</style>
