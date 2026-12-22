<script lang="ts">
import { z } from 'zod'
import { timeout } from '@/utils/utils'
import TutorialLessonSuccessModal from './TutorialLessonSuccessModal.vue'

export const tagName = 'tutorial-lesson-success'

export const isRaw = false

export const detailedDescription = `
Please add tags to the reply message according to the following rules:
1. Only when the user completes the lesson, you must add the tag at the end of the reply message: <tutorial-lesson-success />
2. Within the entire conversation context, the <tutorial-lesson-success /> tag can only appear once
3. Do not add this tag if the user has not completed the lesson or is still studying
4. If this tag has been added before, do not repeat it in subsequent replies
5. The tag must be complete and accurate, with no spelling errors or formatting deviations
Please ensure strict compliance with the above rules, only adding this tag once when the user truly completes the lesson.`

export const attributes = z.object({})
</script>

<script setup lang="ts">
import { onMounted } from 'vue'

import { useCopilot } from '@/components/copilot/context'
import { useModal } from '@/components/ui'

import { useTutorial } from '../tutorial'

const tutorial = useTutorial()
const copilot = useCopilot()
const open = useModal(TutorialLessonSuccessModal)

onMounted(async () => {
  const currentLesson = tutorial.currentLesson
  if (currentLesson?.kind !== 'guided') throw new Error('No guided lesson in progress')
  await timeout(500)
  open({ lesson: currentLesson, startLesson: (lesson) => tutorial.startLesson(lesson) })
  copilot.close()
  await tutorial.endCurrentLesson()
})
</script>

<template>
  <slot />
</template>
