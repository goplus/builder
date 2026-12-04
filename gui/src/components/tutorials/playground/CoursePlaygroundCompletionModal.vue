<script lang="ts">
export type CompletionAction = 'continueEditing' | 'retry' | 'next' | 'exit'
</script>

<script setup lang="ts">
import { computed } from 'vue'

import type { CourseSeries } from '@/apis/course-series'
import { stringifyProjectFullName } from '@/apis/project'
import { UIButton, UIImg, UIModal } from '@/components/ui'
import CourseMarkdown from './CourseMarkdown.vue'

import successImg from './images/success.svg'

const props = defineProps<{
  visible: boolean
  course: { owner: string; name: string; title: string }
  series?: Pick<CourseSeries, 'courses'> | null
  preview?: boolean
  feedback: string | null
}>()

const hasNextCourse = computed(() => {
  if (props.series == null) return false
  const courseIndex = props.series.courses.indexOf(stringifyProjectFullName(props.course.owner, props.course.name))
  return courseIndex >= 0 && courseIndex < props.series.courses.length - 1
})

const completionTitle = computed(() => props.course.title.replace(/^\s*\d+\.\s+/, ''))

const emit = defineEmits<{
  cancelled: []
  resolved: [action: CompletionAction]
}>()
</script>

<template>
  <UIModal
    :visible="visible"
    size="small"
    class="w-111!"
    :mask-closable="false"
    :close-on-esc="false"
    :radar="{ name: 'course-completion', desc: 'Course completion and next Course actions' }"
  >
    <div class="max-h-[calc(100vh-32px)] overflow-y-auto p-6">
      <div class="flex flex-col items-center text-center">
        <UIImg :src="successImg" class="aspect-[2/1] w-full object-contain" />
        <div class="w-full rounded-lg bg-grey-300 px-6 py-8">
          <div class="text-xl/[1.4] font-medium text-title">{{ $t({ en: 'Great!', zh: '太棒了！' }) }}</div>
          <CourseMarkdown
            class="mt-2 text-center"
            :value="
              feedback != null && feedback !== ''
                ? feedback
                : $t({ en: `${completionTitle} course completed`, zh: `${completionTitle}课程已完成` })
            "
          />
        </div>

        <div class="mt-6 w-full flex flex-col gap-3">
          <UIButton
            v-if="hasNextCourse"
            v-radar="{ name: 'course-next', desc: 'Start the next Course' }"
            size="large"
            class="w-full!"
            @click="emit('resolved', 'next')"
          >
            {{ $t({ en: 'Learn next course', zh: '学习下一个课程' }) }}
          </UIButton>
          <UIButton
            v-radar="{ name: 'course-retry', desc: 'Restart the current Course' }"
            type="white"
            size="large"
            class="w-full!"
            @click="emit('resolved', 'retry')"
          >
            {{ $t({ en: 'Try again', zh: '再试一次' }) }}
          </UIButton>
          <UIButton
            v-radar="{ name: 'course-exit', desc: 'Leave the completed course' }"
            type="white"
            size="large"
            class="w-full!"
            @click="emit('resolved', 'exit')"
          >
            {{
              $t(
                preview
                  ? { en: 'Back to editor', zh: '返回编辑器' }
                  : series == null
                    ? { en: 'Back to course', zh: '返回课程详情' }
                    : { en: 'Back to course series', zh: '返回系列课程' }
              )
            }}
          </UIButton>
        </div>
      </div>
    </div>
  </UIModal>
</template>
