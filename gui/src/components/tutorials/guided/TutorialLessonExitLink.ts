import { z } from 'zod'
import { defineComponent, h } from 'vue'
import { useMessageHandle } from '@/utils/exception'
import { useI18n } from '@/utils/i18n'
import { useChildrenWithDefault } from '@/utils/vnode'
import { useGuidedTutorial } from './guided-tutorial'

export const tagName = 'tutorial-lesson-exit-link'

export const isRaw = false

export const description = 'Link to exit the current tutorial lesson.'

export const detailedDescription = `Link to exit the current tutorial lesson. By clicking on the link, \
the user will exit learning of the current lesson. For example, \
<tutorial-lesson-exit-link>Exit Lesson</tutorial-lesson-exit-link> will create such a link with text "Exit Lesson".`

export const attributes = z.object({})

export type Props = {}

export default defineComponent<Props>(
  () => {
    const i18n = useI18n()
    const tutorial = useGuidedTutorial()
    const handleClick = useMessageHandle(
      () => {
        if (tutorial.currentLesson == null) throw new Error('No lesson in progress')
        tutorial.endCurrentLesson()
      },
      {
        en: 'Failed to exit lesson',
        zh: '退出这节课失败'
      }
    ).fn
    const children = useChildrenWithDefault(
      i18n.t({
        en: 'Exit lesson',
        zh: '退出这节课'
      })
    )

    return function render() {
      return h(
        'a',
        {
          href: 'javascript:void(0)',
          onClick: handleClick
        },
        children
      )
    }
  },
  {
    name: 'TutorialLessonExitLink',
    props: {}
  }
)
