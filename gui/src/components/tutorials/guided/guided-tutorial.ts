import { inject, provide, ref } from 'vue'
import type { InjectionKey, WritableComputedRef } from 'vue'
import { isNavigationFailure, NavigationFailureType, type Router } from 'vue-router'

import { DefaultException } from '@/utils/exception'
import type { ReadinessScope } from '@/utils/readiness'
import { cloudHelpers } from '@/models/common/cloud'
import { validateGuidedCourseEntrypoint } from '@/components/course/guided-entrypoint'
import type { GuidedDraftPreview } from '@/components/course-editor/preview'
import { GuidedCourseProject } from '@/models/guided-course/project'
import type { Copilot, Topic } from '@/components/copilot/copilot'
import { tagName as highlightLinkTagName } from '@/components/copilot/markdown-elements/HighlightLink.vue'

import { courseIdentity, type CourseIdentity, type CourseProjectInfo } from '../tutorial'
import { tagName as tutorialCourseSuccessTagName } from './TutorialCourseSuccess.vue'
import { tutorialCourseAbandonDismissal, tutorialCourseAbandonPrediction } from './tutorial-course-abandon'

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

type GuidedContent = Pick<GuidedCourseProject, 'entrypoint' | 'prompt'>

export class GuidedTutorial {
  constructor(
    private copilot: Copilot,
    private router: Router,
    private routeReadiness: ReadinessScope,
    private storedCourse: WritableComputedRef<CourseIdentity | null>
  ) {}

  get currentCourse() {
    return this.storedCourse.value
  }

  // Restarting a preview can open the same sample and route again.
  private previewSessionKeyRef = ref(0)
  get previewSessionKey() {
    return this.previewSessionKeyRef.value
  }

  /** Identifies a draft preview to editors opened from its Guided entrypoint. */
  get previewTitle() {
    const course = this.currentCourse
    return course?.preview == null ? null : course.displayName
  }

  /** Whether the learner has not interacted in the Copilot session of the current course. */
  isCurrentCourseInInitialState(): boolean {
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

  enterCourseProject(project: CourseProjectInfo, content: GuidedContent, seriesID: string | null = null) {
    return this.startSession(courseIdentity(project, seriesID), content)
  }

  /** The originating draft belongs to this preview tab. Other members are previewed from their working copies. */
  async previewCourse(preview: GuidedDraftPreview, selected?: Pick<CourseProjectInfo, 'owner' | 'name'>) {
    let identity: CourseProjectInfo = {
      id: preview.id,
      name: preview.name,
      owner: preview.owner,
      displayName: preview.title
    }
    let content = preview.content
    if (selected != null && (selected.owner !== preview.owner || selected.name !== preview.name)) {
      const serialized = await cloudHelpers.load(selected.owner, selected.name, false)
      const project = new GuidedCourseProject()
      try {
        await project.load(serialized)
        identity = serialized.metadata
        content = { entrypoint: project.entrypoint, prompt: project.prompt }
      } finally {
        project.dispose()
      }
    }
    return this.startSession({ ...courseIdentity(identity, preview.seriesID), preview }, content)
  }

  private async startSession(course: CourseIdentity, content: GuidedContent) {
    const error = validateGuidedCourseEntrypoint(content.entrypoint)
    if (error != null) throw new DefaultException(error)
    try {
      this.copilot.endCurrentSession()
      this.storedCourse.value = course
      this.abandonPredictionCountRef.value = 0

      const failure = await this.router.replace(content.entrypoint)
      if (isNavigationFailure(failure) && !isNavigationFailure(failure, NavigationFailureType.duplicated)) throw failure
      if (course.preview != null) this.previewSessionKeyRef.value++
      await this.routeReadiness.untilReady()

      this.copilot.open()
      await this.copilot.startSession(this.generateTopic(course.id, course.displayName, content))

      this.copilot.notifyUserEvent(
        {
          en: 'Course Started',
          zh: '课程开始'
        },
        'Now the course has just started.'
      )
    } catch (error) {
      console.error('Failed to enter course:', error)
      this.endCurrentCourse()
      throw error
    }
  }

  private generateTopic(id: string, title: string, { prompt, entrypoint }: GuidedContent): GuidedTutorialTopic {
    return {
      isTutorialTopic: true,
      title: { en: title, zh: title },
      description: `\
You are assisting the user in learning the course: ${title}.

### Course Details

<course>
  <course-id>${id}</course-id>
  <course-title>${title}</course-title>
  <course-entrypoint>${entrypoint}</course-entrypoint>
  <course-prompt>
  ${prompt}
  </course-prompt>
</course>

### Guidance

First do some preparation:

* Split the course into smaller steps.

  Each step should be clear and simple. For example:

  - Click <${highlightLinkTagName} selector='project-item[name="project-a"] remove' tip="Click to remove">button remove</${highlightLinkTagName}>
  - Drag API <${highlightLinkTagName} selector='api-references api-reference[name="Sprite.say"]' tip="Drag into code editor">say "Hi"</${highlightLinkTagName}> from API References into the code editor
  - Hover <${highlightLinkTagName} selector='project-item[name="project-a"]' tip="Hover to see the dropdown menu">card of project A</${highlightLinkTagName}> and select menu item "edit"

  If there's already defined steps in the course, divide them into smaller steps as needed.

* Clearly define the course completion criteria.

Then guide the user through each step. For each step:

1. If extra information required, use appropriate tool to gather it.
2. Give short and clear instructions on what the user needs to do.
3. Wait for the user to complete the step. You will get notified about further user events or inputs.
4. If the user has any questions, answer them based on the course information provided. If the question is outside the scope of the course, redirect the user to the core course content.
5. If the user finished current step, move on to the next step.

If all steps are completed according to the criteria, invoke a success dialog using <${tutorialCourseSuccessTagName} />.

**Course Abandon-Prediction and Dismissal**
**Rules:**
Predict abandon when:
1. **Path Deviation**: User repeatedly interacts with UI elements/pages unrelated to the current step's <${highlightLinkTagName}> target or course scope.
2. **Irrelevant Actions**: User frequently performs actions that open unrelated modals, side panels, settings, etc., without returning to the task.

**Protocol:**
When deviation is detected based on the rules above, insert <${tutorialCourseAbandonPrediction.tagName} /> in your response.
When the user returns to the course (by clicking "return to course" or showing clear intent to continue), insert <${tutorialCourseAbandonDismissal.tagName} /> in your response to dismiss and continue.

When coding tasks are involved:

* Before offering coding suggestions, ensure you understand the current code. If not, use appropriate tools to review it first.
* Avoid giving complete solution code directly. Instead, guide the user step-by-step with hints and explanations.
* Prefer to insert code by dragging corresponding items (if available) from "API References" into the code editor over providing manual code snippets.

When tool result received:

* Skip repeating content already mentioned before.
* Continue with the chat before the corresponding tool use.

### example

This is an example for messages between you and the user in a course:

- User event

  course started

- Copilot message

  Welcome to the course! In this course we will learn how to remove a project in XBuilder. We will cover the following steps:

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

  <${tutorialCourseSuccessTagName} />
`,
      reactToEvents: true,
      endable: false
    }
  }

  endCurrentCourse() {
    this.copilot.close()
    this.copilot.endCurrentSession()
    this.storedCourse.value = null
    this.abandonPredictionCountRef.value = 0
  }
}
