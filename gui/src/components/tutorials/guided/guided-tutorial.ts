import { inject, provide, ref } from 'vue'
import type { InjectionKey, WritableComputedRef } from 'vue'
import { isValidEntrypoint, type LocalTrial } from './local-trial'
import { isNavigationFailure, NavigationFailureType, type Router } from 'vue-router'

import type { ReadinessScope } from '@/utils/readiness'
import type { Metadata, ProjectSerialized } from '@/models/project'
import { GuidedLessonProject } from '@/models/guided-lesson/project'
import type { Copilot, Topic } from '@/components/copilot/copilot'
import { tagName as highlightLinkTagName } from '@/components/copilot/markdown-elements/HighlightLink.vue'

import type { LessonIdentifier } from '../tutorial'
import { tagName as tutorialLessonSuccessTagName } from './TutorialLessonSuccess.vue'
import { tutorialLessonAbandonDismissal, tutorialLessonAbandonPrediction } from './tutorial-lesson-abandon'

const guidedTutorialKey: InjectionKey<GuidedTutorial> = Symbol('guided-tutorial')

export function useGuidedTutorial() {
  const tutorial = inject(guidedTutorialKey)
  if (tutorial == null) throw new Error('GuidedTutorial not provided')
  return tutorial
}

export function provideGuidedTutorial(tutorial: GuidedTutorial) {
  provide(guidedTutorialKey, tutorial)
}

export type GuidedTutorialTopic = Topic & {
  isTutorialTopic: true
}

export function isGuidedTutorialTopic(topic: Topic): topic is GuidedTutorialTopic {
  return (topic as GuidedTutorialTopic).isTutorialTopic === true
}

export class GuidedTutorial {
  constructor(
    private copilot: Copilot,
    private router: Router,
    private routeReadiness: ReadinessScope,
    private currentLessonRef: WritableComputedRef<LessonIdentifier | null>
  ) {}

  get currentLesson() {
    return this.currentLessonRef.value
  }

  /** Whether the learner has not interacted in the Copilot session of the current lesson. */
  isCurrentLessonInInitialState(): boolean {
    const session = this.copilot.currentSession
    return session == null || !isGuidedTutorialTopic(session.topic) || !session.userInteracted
  }

  private abandonPredictionCountRef = ref(0)
  predictAbandon() {
    return ++this.abandonPredictionCountRef.value
  }
  dismissAbandon() {
    this.abandonPredictionCountRef.value = 0
  }

  async enterLesson(projectData: ProjectSerialized<Metadata>, courseID: string, signal: AbortSignal): Promise<void> {
    const lessonProject = new GuidedLessonProject()
    lessonProject.disposeOnSignal(signal)
    await lessonProject.load(projectData, signal)
    signal.throwIfAborted()
    const { owner, name } = lessonProject.metadata
    if (owner == null || name == null) throw new Error('Expected a loaded Guided lesson project')
    const topic = this.generateTopic(lessonProject)
    try {
      this.copilot.endCurrentSession()
      this.currentLessonRef.value = { owner, name, courseID }
      this.abandonPredictionCountRef.value = 0

      await this.begin(lessonProject.entrypoint, topic)
    } catch (error) {
      console.error('Failed to enter lesson:', error)
      this.endCurrentLesson()
      throw error
    }
  }

  async startLocalTrial({ entrypoint, prompt, title }: LocalTrial) {
    if (!isValidEntrypoint(entrypoint)) throw new Error('Invalid entrypoint')
    const topic = this.generateTopic({ entrypoint, prompt, metadata: { id: 'local', displayName: title } }, true)
    this.copilot.endCurrentSession()
    await this.begin(entrypoint, { ...topic, endable: true })
  }

  private async begin(entrypoint: string, topic: GuidedTutorialTopic) {
    if (entrypoint) {
      const failure = await this.router.replace(entrypoint)
      if (isNavigationFailure(failure) && !isNavigationFailure(failure, NavigationFailureType.duplicated)) throw failure
      await this.routeReadiness.untilReady()
    }

    this.copilot.open()
    await this.copilot.startSession(topic)

    this.copilot.notifyUserEvent(
      {
        en: 'Lesson Started',
        zh: '开始学习本课'
      },
      'Now the lesson has just started.'
    )
  }

  protected generateTopic(
    lessonProject: Pick<GuidedLessonProject, 'entrypoint' | 'prompt' | 'metadata'>,
    trial = false
  ): GuidedTutorialTopic {
    const { id, displayName: title } = lessonProject.metadata
    if (id == null || title == null) throw new Error('Expected a loaded Guided lesson project')
    const { prompt, entrypoint } = lessonProject
    return {
      isTutorialTopic: true,
      title: { en: title, zh: title },
      description: `\
You are assisting the user in learning the lesson: ${title}.

### Lesson Details

<lesson>
  <lesson-id>${id}</lesson-id>
  <lesson-title>${title}</lesson-title>
  <lesson-entrypoint>${entrypoint}</lesson-entrypoint>
  <lesson-prompt>
  ${prompt}
  </lesson-prompt>
</lesson>

### Guidance

First do some preparation:

* Split the lesson into smaller steps.

  Each step should be clear and simple. For example:

  - Click <${highlightLinkTagName} selector='project-item[name="project-a"] remove' tip="Click to remove">button remove</${highlightLinkTagName}>
  - Drag API <${highlightLinkTagName} selector='api-references api-reference[name="Sprite.say"]' tip="Drag into code editor">say "Hi"</${highlightLinkTagName}> from API References into the code editor
  - Hover <${highlightLinkTagName} selector='project-item[name="project-a"]' tip="Hover to see the dropdown menu">card of project A</${highlightLinkTagName}> and select menu item "edit"

  If there's already defined steps in the lesson, divide them into smaller steps as needed.

* Clearly define the lesson completion criteria.

Then guide the user through each step. For each step:

1. If extra information required, use appropriate tool to gather it.
2. Give short and clear instructions on what the user needs to do.
3. Wait for the user to complete the step. You will get notified about further user events or inputs.
4. If the user has any questions, answer them based on the lesson information provided. If the question is outside the scope of the lesson, redirect the user to the core lesson content.
5. If the user finished current step, move on to the next step.

${
  trial
    ? 'When all steps are complete, congratulate the author in chat. This is a trial without learner progress.'
    : `If all steps are completed according to the criteria, invoke a success dialog using <${tutorialLessonSuccessTagName} />.

**Lesson Abandon-Prediction and Dismissal**
**Rules:**
Predict abandon when:
1. **Path Deviation**: User repeatedly interacts with UI elements/pages unrelated to the current step's <${highlightLinkTagName}> target or lesson scope.
2. **Irrelevant Actions**: User frequently performs actions that open unrelated modals, side panels, settings, etc., without returning to the task.

**Protocol:**
When deviation is detected based on the rules above, insert <${tutorialLessonAbandonPrediction.tagName} /> in your response.
When the user returns to the lesson (by clicking "return to lesson" or showing clear intent to continue), insert <${tutorialLessonAbandonDismissal.tagName} /> in your response to dismiss and continue.`
}

When coding tasks are involved:

* Before offering coding suggestions, ensure you understand the current code. If not, use appropriate tools to review it first.
* Avoid giving complete solution code directly. Instead, guide the user step-by-step with hints and explanations.
* Prefer to insert code by dragging corresponding items (if available) from "API References" into the code editor over providing manual code snippets.

When tool result received:

* Skip repeating content already mentioned before.
* Continue with the chat before the corresponding tool use.

### example

This is an example for messages between you and the user in a lesson:

- User event

  lesson started

- Copilot message

  Welcome to the lesson! In this lesson we will learn how to remove a project in XBuilder. We will cover the following steps:

  1. Go to page "my projects".
  2. Hover the first project in list and click the "Remove" in corner menu.
  3. Confirm the removal in the popup dialog.

  Now let's start with the first step. Please click <${highlightLinkTagName} selector="projects-link" tip="Click to go to My projects">My projects</${highlightLinkTagName}> to go to the "my projects" page.

- User event

  navigated to /user/xxx/projects

- Copilot message

  Great! You are now on the "my projects" page. Please hover <${highlightLinkTagName} selector='project-item[name="project-a"]' tip="Hover to see the corner menu">the first project in the list</${highlightLinkTagName}> and click the "Remove" in the corner menu.

- User event

  Opened modal

- Copilot message

  Please confirm the removal of the project by clicking <${highlightLinkTagName} selector="continue-button" tip="Click to confirm">the confirm button</${highlightLinkTagName}>.

- User event

  Success notification showed: Project removed successfully

- Copilot message

  Great job! You have successfully removed the project.

  ${trial ? '' : `<${tutorialLessonSuccessTagName} />`}
`,
      reactToEvents: true,
      endable: false
    }
  }

  endCurrentLesson() {
    this.copilot.close()
    this.copilot.endCurrentSession()
    this.currentLessonRef.value = null
    this.abandonPredictionCountRef.value = 0
  }
}
