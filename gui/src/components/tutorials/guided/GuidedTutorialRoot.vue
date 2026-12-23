<script lang="ts" setup>
import { onMounted, watch } from 'vue'
import { useMessageHandle } from '@/utils/exception'
import { takeLocalTrial } from './local-trial'

import { useI18n } from '@/utils/i18n'

import { useCopilot } from '@/components/copilot/context'

import { isGuidedTutorialTopic, provideGuidedTutorial, type GuidedTutorial } from './guided-tutorial'
import * as tutorialLessonSuccess from './TutorialLessonSuccess.vue'
import * as tutorialLessonExitLink from './TutorialLessonExitLink'
import { tutorialLessonAbandonPrediction, tutorialLessonAbandonDismissal } from './tutorial-lesson-abandon'

const props = defineProps<{
  guidedTutorial: GuidedTutorial
}>()

const i18n = useI18n()
const copilot = useCopilot()

// TODO: ensure `RegExp.escape` available & use `RegExp.escape` instead
const tutorialLessonSuccessPattern = new RegExp(`<${tutorialLessonSuccess.tagName.replace('-', '\\-')}\\b`)

watch(
  () => props.guidedTutorial.currentLesson,
  (currentLesson, _, onCleanup) => {
    if (currentLesson == null) return

    const disposers = [
      copilot.registerCustomElement({
        tagName: tutorialLessonSuccess.tagName,
        description: tutorialLessonSuccess.detailedDescription,
        attributes: tutorialLessonSuccess.attributes,
        isRaw: tutorialLessonSuccess.isRaw,
        component: tutorialLessonSuccess.default
      }),
      copilot.registerCustomElement({
        tagName: tutorialLessonExitLink.tagName,
        description: tutorialLessonExitLink.description,
        attributes: tutorialLessonExitLink.attributes,
        isRaw: tutorialLessonExitLink.isRaw,
        component: tutorialLessonExitLink.default
      }),
      copilot.registerCustomElement(tutorialLessonAbandonPrediction),
      copilot.registerCustomElement(tutorialLessonAbandonDismissal),
      copilot.registerQuickInputProvider({
        provideQuickInput(lastCopilotMessage, topic) {
          if (topic == null || !isGuidedTutorialTopic(topic)) return []
          if (lastCopilotMessage?.content != null && tutorialLessonSuccessPattern.test(lastCopilotMessage.content)) {
            return []
          }
          return [
            {
              text: {
                en: 'Next step',
                zh: '下一步'
              },
              message: {
                role: 'user',
                type: 'text',
                content: i18n.t({
                  en: 'I did what you asked. Tell me what to do next.',
                  zh: '我按你说的操作了，接下来该做什么？'
                })
              }
            }
          ]
        }
      })
    ]

    onCleanup(() => {
      for (const dispose of disposers) {
        dispose()
      }
    })
  },
  {
    immediate: true
  }
)

provideGuidedTutorial(props.guidedTutorial)
const trial = useMessageHandle(
  async () => {
    const data = takeLocalTrial()
    if (data) await props.guidedTutorial.startLocalTrial(data)
  },
  { en: 'Failed to preview lesson', zh: '无法预览这节课' }
)
onMounted(() => trial.fn())
</script>

<template>
  <slot />
</template>
