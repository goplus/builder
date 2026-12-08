import { inject, provide, shallowRef } from 'vue'
import type { InjectionKey } from 'vue'

import { isNavigationFailure, type Router } from 'vue-router'

import { Cancelled } from '@/utils/exception'
import type { ProjectIdentifier } from '@/utils/project-route'
import type { CourseKind, TutorialCourse } from '@/apis/course-series'
import { cloudHelpers } from '@/models/common/cloud'
import { getLessonPlaygroundRoute, getTutorialCoursePageRoute, getLessonStartRoute } from '@/apps/xbuilder/router'

import type { GuidedTutorial } from './guided/guided-tutorial'
import { assertCourseInSeries } from './series-navigation'
type GuidedTutorialController = Pick<
  GuidedTutorial,
  'currentLesson' | 'enterLesson' | 'endCurrentLesson' | 'isCurrentLessonInInitialState'
>
type TutorialRouter = Pick<Router, 'push' | 'replace'>

const tutorialKey: InjectionKey<Tutorial> = Symbol('tutorial')

export enum CourseState {
  InProgress = 'in-progress',
  Completed = 'completed'
}

export type LessonIdentifier = ProjectIdentifier & { courseID: string }

export type CurrentLesson = LessonIdentifier & {
  kind: CourseKind
  state: CourseState
}

export function useTutorial() {
  const tutorial = inject(tutorialKey)
  if (tutorial == null) throw new Error('Tutorial not provided')
  return tutorial
}

export function provideTutorial(tutorial: Tutorial) {
  provide(tutorialKey, tutorial)
}

export class Tutorial {
  private currentPlaygroundCourseRef = shallowRef<CurrentLesson | null>(null)
  private playgroundCourseProgressed = false

  constructor(
    private guidedTutorial: GuidedTutorialController,
    private router: TutorialRouter
  ) {}

  get currentLesson(): CurrentLesson | null {
    const currentPlaygroundCourse = this.currentPlaygroundCourseRef.value
    if (currentPlaygroundCourse != null) return currentPlaygroundCourse
    const currentGuidedCourse = this.guidedTutorial.currentLesson
    return currentGuidedCourse == null
      ? null
      : {
          owner: currentGuidedCourse.owner,
          name: currentGuidedCourse.name,
          courseID: currentGuidedCourse.courseID,
          kind: 'guided',
          state: CourseState.InProgress
        }
  }

  /**
   * Whether the current course has made no progress.
   * A Playground Course has progress once `notifyPlaygroundCourseProgressed` is called after it started.
   */
  isCurrentLessonInInitialState(): boolean {
    const currentLesson = this.currentLesson
    if (currentLesson == null) return true
    if (currentLesson.kind === 'guided') return this.guidedTutorial.isCurrentLessonInInitialState()
    return !this.playgroundCourseProgressed
  }

  /** URL of the Start page used by course links and startLesson. */
  getLessonStartRoute(course: LessonIdentifier): string {
    return getLessonStartRoute(course)
  }

  /**
   * Navigates to the Start page, which calls enterLesson.
   * Restarting the current course replaces its history entry. If navigation is blocked,
   * this throws Cancelled and leaves the current course running.
   */
  async startLesson(course: LessonIdentifier) {
    const currentLesson = this.currentLesson
    const restart =
      currentLesson?.owner === course.owner &&
      currentLesson.name === course.name &&
      currentLesson.courseID === course.courseID
    const route = this.getLessonStartRoute(course)
    const failure = await (restart ? this.router.replace(route) : this.router.push(route))
    if (isNavigationFailure(failure)) throw new Cancelled(failure)
  }

  /** Opens the Playground or loads the Guided course at its entrypoint. */
  async enterLesson(course: ProjectIdentifier, series: TutorialCourse, signal: AbortSignal) {
    signal.throwIfAborted()
    assertCourseInSeries(series, course)
    if (series.kind === 'guided') {
      const courseData = await cloudHelpers.load(course.owner, course.name, true, signal)
      signal.throwIfAborted()
      await this.guidedTutorial.enterLesson(courseData, series.id, signal)
      return
    }
    const failure = await this.router.replace(getLessonPlaygroundRoute({ ...course, courseID: series.id }))
    if (isNavigationFailure(failure)) throw failure
  }

  async endCurrentLesson(): Promise<void> {
    const currentLesson = this.currentLesson
    if (currentLesson == null) return
    if (currentLesson.kind === 'guided') {
      this.guidedTutorial.endCurrentLesson()
    } else if (currentLesson.kind === 'playground') {
      await this.router.push(getTutorialCoursePageRoute(currentLesson.courseID, currentLesson))
    }
  }

  notifyPlaygroundCourseStarted({ owner, name, courseID }: LessonIdentifier) {
    if (this.guidedTutorial.currentLesson != null) this.guidedTutorial.endCurrentLesson()
    this.playgroundCourseProgressed = false
    this.currentPlaygroundCourseRef.value = {
      owner,
      name,
      courseID,
      kind: 'playground',
      state: CourseState.InProgress
    }
  }

  notifyPlaygroundCourseProgressed(course: ProjectIdentifier) {
    const current = this.currentPlaygroundCourseRef.value
    if (current == null || current.owner !== course.owner || current.name !== course.name) return
    this.playgroundCourseProgressed = true
  }

  notifyPlaygroundCourseCompleted(course: ProjectIdentifier) {
    const current = this.currentPlaygroundCourseRef.value
    if (current == null || current.owner !== course.owner || current.name !== course.name) return
    this.currentPlaygroundCourseRef.value = { ...current, state: CourseState.Completed }
  }

  notifyPlaygroundCourseEnded(course: ProjectIdentifier) {
    const current = this.currentPlaygroundCourseRef.value
    if (current == null || current.owner !== course.owner || current.name !== course.name) return
    this.currentPlaygroundCourseRef.value = null
  }
}
