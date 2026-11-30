import { inject, provide, shallowRef } from 'vue'
import type { InjectionKey } from 'vue'

import { isNavigationFailure, type Router } from 'vue-router'

import type { Course, CourseKind } from '@/apis/course'
import type { CourseSeries } from '@/apis/course-series'
import type { Metadata } from '@/models/project'
import {
  getCoursePlaygroundRoute,
  getCourseStartRoute,
  getCourseSeriesPageRoute,
  getProjectPageRoute,
  getProjectStartRoute
} from '@/apps/xbuilder/router'
import { Cancelled } from '@/utils/exception'

import type { GuidedTutorial } from './guided/guided-tutorial'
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

export type CourseProjectInfo = Pick<Metadata, 'id' | 'owner' | 'name' | 'displayName'>
export type CourseIdentity = { id: string; seriesID: string } | (CourseProjectInfo & { seriesID: null })

export function standaloneCourseIdentity({ id, owner, name, displayName }: CourseProjectInfo): CourseIdentity {
  return { id, owner, name, displayName, seriesID: null }
}

export type CurrentCourse = CourseIdentity & {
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
          ...currentGuidedCourse,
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
  getCourseStartRoute(courseSeriesID: string, courseID: string): string {
    return getCourseStartRoute(courseSeriesID, courseID)
  }

  /**
   * Navigates to the Start page, which then calls enterCourse to load and enter the course.
   * Restarting the current course replaces its history entry. If leaving the current page is blocked,
   * this throws Cancelled and leaves the current course running.
   */
  async startCourse(courseSeriesID: string, courseID: string): Promise<void> {
    const currentCourse = this.currentCourse
    const restart = currentCourse?.id === courseID && currentCourse.seriesID === courseSeriesID
    const route = this.getCourseStartRoute(courseSeriesID, courseID)
    const failure = await (restart ? this.router.replace(route) : this.router.push(route))
    if (isNavigationFailure(failure)) throw new Cancelled(failure)
  }

  /**
   * Called by the Start page after it loads the course and series. Validates their relationship and
   * replaces the Start page with the course destination. Startup failures remain there for retry.
   */
  async enterCourse(course: Course, series: CourseSeries): Promise<void> {
    if (!series.courseIDs.includes(course.id)) throw new Error(`course ${course.id} is not in series ${series.id}`)

    this.guidedTutorial.endCurrentCourse()

    if (course.kind === 'guided') {
      await this.guidedTutorial.enterCourse(course, series)
    } else if (course.kind === 'playground') {
      const failure = await this.router.replace(getCoursePlaygroundRoute(series.id, course.id))
      if (isNavigationFailure(failure)) throw failure
    }
  }

  async restartCurrentCourse(): Promise<void> {
    const course = this.currentCourse
    if (course == null) return
    if (course.seriesID != null) return this.startCourse(course.seriesID, course.id)
    const failure = await this.router.replace(getProjectStartRoute(course.owner, course.name))
    if (isNavigationFailure(failure)) throw new Cancelled(failure)
  }

  async endCurrentCourse(): Promise<void> {
    const currentCourse = this.currentCourse
    if (currentCourse == null) return
    if (currentCourse.kind === 'guided') {
      this.guidedTutorial.endCurrentCourse()
    } else if (currentCourse.kind === 'playground') {
      const exitRoute =
        currentCourse.seriesID == null
          ? getProjectPageRoute(currentCourse.owner, currentCourse.name)
          : getCourseSeriesPageRoute(currentCourse.seriesID, currentCourse.id)
      await this.router.push(exitRoute)
    }
  }

  notifyPlaygroundCourseStarted(courseID: string, seriesID: string) {
    this.startPlaygroundSession({ id: courseID, seriesID })
  }

  notifyPlaygroundProjectStarted(course: CourseProjectInfo) {
    if (this.guidedTutorial.currentCourse != null) this.guidedTutorial.endCurrentCourse()
    this.startPlaygroundSession(standaloneCourseIdentity(course))
  }

  private startPlaygroundSession(course: CourseIdentity) {
    this.playgroundCourseProgressed = false
    this.currentPlaygroundCourseRef.value = {
      ...course,
      kind: 'playground',
      state: CourseState.InProgress
    }
  }

  notifyPlaygroundCourseProgressed(courseID: string) {
    if (this.currentPlaygroundCourseRef.value?.id !== courseID) return
    this.playgroundCourseProgressed = true
  }

  notifyPlaygroundCourseCompleted(courseID: string) {
    const currentPlaygroundCourse = this.currentPlaygroundCourseRef.value
    if (currentPlaygroundCourse == null || currentPlaygroundCourse.id !== courseID) return
    this.currentPlaygroundCourseRef.value = { ...currentPlaygroundCourse, state: CourseState.Completed }
  }

  notifyPlaygroundCourseEnded(courseID: string) {
    const currentPlaygroundCourse = this.currentPlaygroundCourseRef.value
    if (currentPlaygroundCourse == null || currentPlaygroundCourse.id !== courseID) return
    this.currentPlaygroundCourseRef.value = null
  }
}
