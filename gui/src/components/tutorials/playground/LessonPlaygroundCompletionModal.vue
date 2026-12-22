<script lang="ts">
export type CompletionAction = 'continueEditing' | 'retry' | 'next' | 'exit'
</script>

<script setup lang="ts">
import { computed } from 'vue'

import type { LocaleMessage } from '@/utils/i18n'
import type { PlaygroundLessonProject } from '@/models/playground-lesson/project'
import { UIButton, UIImg, UIModalDialog } from '@/components/ui'
import LessonMarkdown from './LessonMarkdown.vue'

import successImg from './images/success.svg'

const props = defineProps<{
  visible: boolean
  lesson: PlaygroundLessonProject
  hasNextLesson: boolean
  feedback: string | null
  exitLabel: LocaleMessage
}>()

const completionTitle = computed(() =>
  (props.lesson.metadata.displayName || props.lesson.name || '').replace(/^\s*\d+\.\s+/, '')
)

const emit = defineEmits<{
  cancelled: []
  resolved: [action: CompletionAction]
}>()
</script>

<template>
  <UIModalDialog
    :visible="visible"
    size="small"
    class="w-111!"
    :mask-closable="false"
    :close-on-esc="false"
    :radar="{ name: 'lesson-completion', desc: 'Lesson completion and next lesson actions' }"
  >
    <div class="max-h-[calc(100vh-32px)] overflow-y-auto p-6">
      <div class="flex flex-col items-center text-center">
        <UIImg :src="successImg" class="aspect-[2/1] w-full object-contain" />
        <div class="w-full rounded-lg bg-grey-300 px-6 py-8">
          <div class="text-xl/[1.4] font-medium text-title">
            {{ $t({ en: 'Lesson Complete', zh: '本节课已完成' }) }}
          </div>
          <LessonMarkdown
            class="mt-2 text-center"
            :value="
              feedback != null && feedback !== ''
                ? feedback
                : $t({ en: `${completionTitle} lesson completed`, zh: `${completionTitle}已完成` })
            "
          />
        </div>

        <div class="mt-6 w-full flex flex-col gap-3">
          <UIButton
            v-if="hasNextLesson"
            v-radar="{ name: 'lesson-next', desc: 'Start the next lesson' }"
            size="large"
            class="w-full!"
            @click="emit('resolved', 'next')"
          >
            {{ $t({ en: 'Start next lesson', zh: '开始下一课' }) }}
          </UIButton>
          <UIButton
            v-radar="{ name: 'lesson-retry', desc: 'Restart the current lesson' }"
            type="white"
            size="large"
            class="w-full!"
            @click="emit('resolved', 'retry')"
          >
            {{ $t({ en: 'Practice again', zh: '再练一次' }) }}
          </UIButton>
          <UIButton
            v-radar="{ name: 'lesson-exit', desc: exitLabel.en }"
            type="white"
            size="large"
            class="w-full!"
            @click="emit('resolved', 'exit')"
          >
            {{ $t(exitLabel) }}
          </UIButton>
        </div>
      </div>
    </div>
  </UIModalDialog>
</template>
