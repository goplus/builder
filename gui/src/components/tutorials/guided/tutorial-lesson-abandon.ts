import { onMounted, defineComponent } from 'vue'
import { z } from 'zod'

import type { CustomElementDefinition } from '@/components/copilot/copilot'

import { useGuidedTutorial } from './guided-tutorial'

type Props = {}

// Maximum number of consecutive abandon predictions allowed before automatically ending the lesson
const maxAbandonPredictionCount = 3

const predictionTagName = 'tutorial-lesson-abandon-prediction'
export const tutorialLessonAbandonPrediction: CustomElementDefinition = {
  tagName: predictionTagName,
  isRaw: false,
  description: `When user deviates from the lesson content, \
add <${predictionTagName} /> at the beginning of your message to trigger an abandon prediction.`,
  attributes: z.object({}),
  component: defineComponent<Props>(
    () => {
      const tutorial = useGuidedTutorial()
      onMounted(() => {
        const count = tutorial.predictAbandon()
        if (count > maxAbandonPredictionCount) {
          tutorial.endCurrentLesson()
        }
      })

      return function render() {
        return null
      }
    },
    {
      name: 'TutorialLessonAbandonPrediction',
      props: {}
    }
  )
}

const dismissalTagName = 'tutorial-lesson-abandon-dismissal'
export const tutorialLessonAbandonDismissal: CustomElementDefinition = {
  tagName: dismissalTagName,
  isRaw: false,
  description: `When user returns to the lesson content after an abandon prediction, \
add <${dismissalTagName} /> at the beginning of your message to dismiss the abandon prediction.`,
  attributes: z.object({}),
  component: defineComponent<Props>(
    () => {
      const tutorial = useGuidedTutorial()
      onMounted(() => tutorial.dismissAbandon())

      return function render() {
        return null
      }
    },
    {
      name: 'TutorialLessonAbandonDismissal',
      props: {}
    }
  )
}
