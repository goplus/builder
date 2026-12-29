import { inject, provide, shallowRef } from 'vue'
import type { InjectionKey } from 'vue'

import { isNavigationFailure, type Router } from 'vue-router'

import { Cancelled } from '@/utils/exception'
import type { ProjectIdentifier } from '@/utils/project-route'
import type { CourseKind, Course } from '@/apis/course'
import type { CloudStorage } from '@/stores/cloud'
import { getLessonPlaygroundRoute, getCoursePageRoute, getLessonStartRoute } from '@/apps/xbuilder/router'

import type { GuidedTutorial } from './guided/guided-tutorial'
import { assertLessonInCourse } from './lesson-navigation'
type GuidedTutorialController = Pick<
  GuidedTutorial,
  'currentLesson' | 'enterLesson' | 'endCurrentLesson' | 'isCurrentLessonInInitialState'
>
type TutorialRouter = Pick<Router, 'push' | 'replace'>

const tutorialKey: InjectionKey<Tutorial> = Symbol('tutorial')

export enum LessonState {
  InProgress = 'in-progress',
  Completed = 'completed'
}

export type LessonIdentifier = ProjectIdentifier & { courseID: string }

export type CurrentLesson = LessonIdentifier & {
  kind: CourseKind
  state: LessonState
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
  private currentPlaygroundLessonRef = shallowRef<CurrentLesson | null>(null)
  private playgroundLessonProgressed = false

  constructor(
    private guidedTutorial: GuidedTutorialController,
    private router: TutorialRouter,
    private cloudStorage: CloudStorage
  ) {}

  get currentLesson(): CurrentLesson | null {
    const currentPlaygroundLesson = this.currentPlaygroundLessonRef.value
    if (currentPlaygroundLesson != null) return currentPlaygroundLesson
    const currentGuidedLesson = this.guidedTutorial.currentLesson
    return currentGuidedLesson == null
      ? null
      : {
          owner: currentGuidedLesson.owner,
          name: currentGuidedLesson.name,
          courseID: currentGuidedLesson.courseID,
          kind: 'guided',
          state: LessonState.InProgress
        }
  }

  /**
   * Whether the current lesson has made no progress.
   * A Playground lesson has progress once `notifyPlaygroundLessonProgressed` is called after it started.
   */
  isCurrentLessonInInitialState(): boolean {
    const currentLesson = this.currentLesson
    if (currentLesson == null) return true
    if (currentLesson.kind === 'guided') return this.guidedTutorial.isCurrentLessonInInitialState()
    return !this.playgroundLessonProgressed
  }

  /** URL of the Start page used by lesson links and startLesson. */
  getLessonStartRoute(lesson: LessonIdentifier): string {
    return getLessonStartRoute(lesson)
  }

  /**
   * Navigates to the Start page, which calls enterLesson.
   * Restarting the current lesson replaces its history entry. If navigation is blocked,
   * this throws Cancelled and leaves the current lesson running.
   */
  async startLesson(lesson: LessonIdentifier) {
    const currentLesson = this.currentLesson
    const restart =
      currentLesson?.owner === lesson.owner &&
      currentLesson.name === lesson.name &&
      currentLesson.courseID === lesson.courseID
    const route = this.getLessonStartRoute(lesson)
    const failure = await (restart ? this.router.replace(route) : this.router.push(route))
    if (isNavigationFailure(failure)) throw new Cancelled(failure)
  }

  /** Opens the Playground or loads the Guided lesson at its entrypoint. */
  async enterLesson(project: ProjectIdentifier, course: Course, signal: AbortSignal) {
    signal.throwIfAborted()
    if (course.kind === 'guided') {
      const cloudRecord = await this.cloudStorage.open(project.owner, project.name, signal)
      signal.throwIfAborted()
      assertLessonInCourse(course, cloudRecord.data)
      await this.guidedTutorial.enterLesson(cloudRecord, course.id, signal)
      return
    }
    const failure = await this.router.replace(getLessonPlaygroundRoute({ ...project, courseID: course.id }))
    if (isNavigationFailure(failure)) throw failure
  }

  async endCurrentLesson(): Promise<void> {
    const currentLesson = this.currentLesson
    if (currentLesson == null) return
    if (currentLesson.kind === 'guided') {
      this.guidedTutorial.endCurrentLesson()
    } else if (currentLesson.kind === 'playground') {
      await this.router.push(getCoursePageRoute(currentLesson.courseID, currentLesson))
    }
  }

  notifyPlaygroundLessonStarted({ owner, name, courseID }: LessonIdentifier) {
    if (this.guidedTutorial.currentLesson != null) this.guidedTutorial.endCurrentLesson()
    this.playgroundLessonProgressed = false
    this.currentPlaygroundLessonRef.value = {
      owner,
      name,
      courseID,
      kind: 'playground',
      state: LessonState.InProgress
    }
  }

  notifyPlaygroundLessonProgressed(project: ProjectIdentifier) {
    const current = this.currentPlaygroundLessonRef.value
    if (current == null || current.owner !== project.owner || current.name !== project.name) return
    this.playgroundLessonProgressed = true
  }

  notifyPlaygroundLessonCompleted(project: ProjectIdentifier) {
    const current = this.currentPlaygroundLessonRef.value
    if (current == null || current.owner !== project.owner || current.name !== project.name) return
    this.currentPlaygroundLessonRef.value = { ...current, state: LessonState.Completed }
  }

  notifyPlaygroundLessonEnded(project: ProjectIdentifier) {
    const current = this.currentPlaygroundLessonRef.value
    if (current == null || current.owner !== project.owner || current.name !== project.name) return
    this.currentPlaygroundLessonRef.value = null
  }
}
