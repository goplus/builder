import { inject, provide, shallowRef } from 'vue'
import type { InjectionKey } from 'vue'

import { isNavigationFailure, type Router } from 'vue-router'

import { ProjectType, stringifyProjectFullName } from '@/apis/project'
import type { CourseKind } from '@/apis/course-series'
import type { Metadata, ProjectSerialized } from '@/models/project'
import { GuidedCourseProject } from '@/models/guided-course/project'
import type { GuidedDraftPreview } from '@/components/course-editor/preview'
import {
  getCourseSeriesPageRoute,
  getProjectPageRoute,
  getProjectPlaygroundRoute,
  getProjectStartRoute
} from '@/apps/xbuilder/router'
import { Cancelled, DefaultException } from '@/utils/exception'

import type { GuidedTutorial } from './guided/guided-tutorial'
type GuidedTutorialController = Pick<
  GuidedTutorial,
  'currentCourse' | 'enterCourseProject' | 'previewCourse' | 'endCurrentCourse' | 'isCurrentCourseInInitialState'
>
type TutorialRouter = Pick<Router, 'push' | 'replace'>

const tutorialKey: InjectionKey<Tutorial> = Symbol('tutorial')

export enum CourseState {
  InProgress = 'in-progress',
  Completed = 'completed'
}

export type CourseProjectInfo = Pick<Metadata, 'id' | 'owner' | 'name' | 'displayName'>
export type CourseIdentity = CourseProjectInfo & { seriesID: string | null; preview?: GuidedDraftPreview }

export function courseIdentity(
  { id, owner, name, displayName }: CourseProjectInfo,
  seriesID: string | null
): CourseIdentity {
  return { id, owner, name, displayName, seriesID }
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

  async startCourse(
    course: Pick<CourseProjectInfo, 'owner' | 'name'>,
    seriesID: string | null,
    preview?: GuidedDraftPreview
  ) {
    if (preview != null) {
      await this.guidedTutorial.previewCourse(preview, course)
      return
    }
    const current = this.currentCourse
    const restart = current?.owner === course.owner && current.name === course.name && current.seriesID === seriesID
    const route = getProjectStartRoute(course.owner, course.name, seriesID)
    const failure = await (restart ? this.router.replace(route) : this.router.push(route))
    if (isNavigationFailure(failure)) throw new Cancelled(failure)
  }

  async restartCurrentCourse() {
    const course = this.currentCourse
    if (course != null) await this.startCourse(course, course.seriesID, course.preview)
  }

  async enterCourse(course: ProjectSerialized<Metadata>, seriesID: string | null, signal: AbortSignal) {
    const { metadata } = course
    if (metadata.type === ProjectType.PlaygroundCourse) {
      const failure = await this.router.replace(getProjectPlaygroundRoute(metadata.owner, metadata.name, seriesID))
      if (isNavigationFailure(failure)) throw failure
      return
    }
    if (metadata.type !== ProjectType.GuidedCourse) {
      throw new DefaultException({ en: 'This project is not a course.', zh: '此项目不是课程。' })
    }
    const project = new GuidedCourseProject()
    project.disposeOnSignal(signal)
    await project.load(course, signal)
    signal.throwIfAborted()
    await this.guidedTutorial.enterCourseProject(metadata, project, seriesID)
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
          : getCourseSeriesPageRoute(
              currentCourse.seriesID,
              stringifyProjectFullName(currentCourse.owner, currentCourse.name)
            )
      await this.router.push(exitRoute)
    }
  }

  notifyPlaygroundProjectStarted(course: CourseProjectInfo, seriesID: string | null = null) {
    if (this.guidedTutorial.currentCourse != null) this.guidedTutorial.endCurrentCourse()
    this.playgroundCourseProgressed = false
    this.currentPlaygroundCourseRef.value = {
      ...courseIdentity(course, seriesID),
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
