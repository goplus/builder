<script lang="ts">
export const lessonListRowsPerPage = 2
</script>

<script setup lang="ts">
import { computed } from 'vue'

import type { Course } from '@/apis/course'
import type { ProjectRecordData } from '@/apis/project'
import { lessonItemHeight } from '@/components/course/card-layout'
import { UIEmpty, UIPagination } from '@/components/ui'
import { useRouteQueryParamInt } from '@/utils/route'

const coursePadding = 20
const height = lessonListRowsPerPage * (lessonItemHeight + coursePadding) - coursePadding

const props = defineProps<{
  /** A course not divided into units, whose lessons are shown a page at a time. */
  course: Course
  numInRow: number
  lessons: ProjectRecordData[]
}>()

defineSlots<{
  lesson(props: { lesson: ProjectRecordData }): unknown
}>()

const requestedPage = useRouteQueryParamInt('p', 1)
const page = computed({
  get: () => Math.max(1, Math.min(requestedPage.value, pageTotal.value)),
  set: (value) => (requestedPage.value = value)
})
const pageSize = computed(() => props.numInRow * lessonListRowsPerPage)
const pageTotal = computed(() => Math.ceil(props.lessons.length / pageSize.value))

const shownLessons = computed(() => props.lessons.slice((page.value - 1) * pageSize.value, page.value * pageSize.value))
</script>

<template>
  <div class="flex flex-col">
    <div :style="{ '--num-in-row': numInRow }">
      <template v-if="lessons.length === 0">
        <UIEmpty size="large" img="box" :style="{ height: `${height}px` }">
          {{
            $t({
              zh: '暂时没有可学习的内容',
              en: 'No lessons are available yet.'
            })
          }}
        </UIEmpty>
      </template>
      <template v-else>
        <ul class="grid grid-cols-[repeat(var(--num-in-row),minmax(0,1fr))] gap-5">
          <template v-for="lesson in shownLessons" :key="lesson.id">
            <slot name="lesson" :lesson="lesson" />
          </template>
        </ul>
      </template>
    </div>
    <UIPagination v-show="pageTotal > 1" v-model:current="page" class="mt-9 self-center" :total="pageTotal" />
  </div>
</template>
