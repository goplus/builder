import { inject, provide, shallowRef } from 'vue'
import type { InjectionKey } from 'vue'

import { isNavigationFailure, type Router } from 'vue-router'

import { Cancelled } from '@/utils/exception'
import type { ProjectIdentifier } from '@/utils/project-route'
import type { CourseKind, CourseSeries } from '@/apis/course-series'
import { cloudHelpers } from '@/models/common/cloud'
import { getCoursePlaygroundRoute, getCourseSeriesPageRoute, getCourseStartRoute } from '@/apps/xbuilder/router'

import type { GuidedTutorial } from './guided/guided-tutorial'
import { assertCourseInSeries } from './series-navigation'
type GuidedTutorialController = Pick<
  GuidedTutorial,
  'currentCourse' | 'enterCourse' | 'endCurrentCourse' | 'isCurrentCourseInInitialState'
>
type TutorialRouter = Pick<Router, 'push' | 'replace'>

const tutorialKey: InjectionKey<Tutorial> = Symbol('tutorial')

export enum CourseState {
  InProgress = 'in-progress',
  Completed = 'completed'
}

export type CourseIdentifier = ProjectIdentifier & { seriesID: string }

export type CurrentCourse = CourseIdentifier & {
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
  private currentPlaygroundCourseRef = shallowRef<CurrentCourse | null>(null)
  private playgroundCourseProgressed = false

  constructor(
    private guidedTutorial: GuidedTutorialController,
    private router: TutorialRouter
  ) {}

  get currentCourse(): CurrentCourse | null {
    const currentPlaygroundCourse = this.currentPlaygroundCourseRef.value
    if (currentPlaygroundCourse != null) return currentPlaygroundCourse
    const currentGuidedCourse = this.guidedTutorial.currentCourse
    return currentGuidedCourse == null
      ? null
      : {
          owner: currentGuidedCourse.owner,
          name: currentGuidedCourse.name,
          seriesID: currentGuidedCourse.seriesID,
          kind: 'guided',
          state: CourseState.InProgress
        }
  }

  /**
   * Whether the current course has made no progress.
   * A Playground Course has progress once `notifyPlaygroundCourseProgressed` is called after it started.
   */
  isCurrentCourseInInitialState(): boolean {
    const currentCourse = this.currentCourse
    if (currentCourse == null) return true
    if (currentCourse.kind === 'guided') return this.guidedTutorial.isCurrentCourseInInitialState()
    return !this.playgroundCourseProgressed
  }

  /** URL of the Start page used by course links and startCourse. */
  getCourseStartRoute(course: CourseIdentifier): string {
    return getCourseStartRoute(course)
  }

  /**
   * Navigates to the Start page, which calls enterCourse.
   * Restarting the current course replaces its history entry. If navigation is blocked,
   * this throws Cancelled and leaves the current course running.
   */
  async startCourse(course: CourseIdentifier) {
    const currentCourse = this.currentCourse
    const restart =
      currentCourse?.owner === course.owner &&
      currentCourse.name === course.name &&
      currentCourse.seriesID === course.seriesID
    const route = this.getCourseStartRoute(course)
    const failure = await (restart ? this.router.replace(route) : this.router.push(route))
    if (isNavigationFailure(failure)) throw new Cancelled(failure)
  }

  /** Opens the Playground or loads the Guided course at its entrypoint. */
  async enterCourse(course: ProjectIdentifier, series: CourseSeries, signal: AbortSignal) {
    signal.throwIfAborted()
    if (series.kind === 'guided') {
      const courseData = await cloudHelpers.load(course.owner, course.name, true, signal)
      signal.throwIfAborted()
      assertCourseInSeries(series, courseData.metadata)
      await this.guidedTutorial.enterCourse(courseData, series.id, signal)
      return
    }
    const failure = await this.router.replace(getCoursePlaygroundRoute({ ...course, seriesID: series.id }))
    if (isNavigationFailure(failure)) throw failure
  }

  async endCurrentCourse(): Promise<void> {
    const currentCourse = this.currentCourse
    if (currentCourse == null) return
    if (currentCourse.kind === 'guided') {
      this.guidedTutorial.endCurrentCourse()
    } else if (currentCourse.kind === 'playground') {
      await this.router.push(getCourseSeriesPageRoute(currentCourse.seriesID, currentCourse))
    }
  }

  notifyPlaygroundCourseStarted({ owner, name, seriesID }: CourseIdentifier) {
    if (this.guidedTutorial.currentCourse != null) this.guidedTutorial.endCurrentCourse()
    this.playgroundCourseProgressed = false
    this.currentPlaygroundCourseRef.value = {
      owner,
      name,
      seriesID,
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
