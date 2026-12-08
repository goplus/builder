import { createMemoryHistory, createRouter } from 'vue-router'
import { describe, expect, it, vi } from 'vitest'

import { Cancelled } from '@/utils/exception'

import { CourseState, Tutorial, type LessonIdentifier } from './tutorial'

const course = { owner: 'owner', name: 'lesson', courseID: 'series-1' }

function makeControllers() {
  return {
    guided: {
      currentLesson: null as LessonIdentifier | null,
      endCurrentLesson: vi.fn(),
      enterLesson: vi.fn(),
      isCurrentLessonInInitialState: vi.fn().mockReturnValue(true)
    },
    router: { push: vi.fn().mockResolvedValue(undefined), replace: vi.fn().mockResolvedValue(undefined) }
  }
}

describe('Tutorial', () => {
  it('opens the Start page without entering the course', async () => {
    const { guided, router } = makeControllers()
    const tutorial = new Tutorial(guided, router)

    await tutorial.startLesson(course)

    expect(router.push).toHaveBeenCalledWith('/project/owner/lesson/start?course=series-1')
    expect(guided.endCurrentLesson).not.toHaveBeenCalled()
  })

  it('replaces the Start route when restarting the current course', async () => {
    const { guided, router } = makeControllers()
    const tutorial = new Tutorial(guided, router)
    tutorial.notifyPlaygroundCourseStarted(course)

    await tutorial.startLesson(course)

    expect(router.replace).toHaveBeenCalledWith('/project/owner/lesson/start?course=series-1')
    expect(router.push).not.toHaveBeenCalled()
    expect(tutorial.currentLesson).toEqual({ ...course, kind: 'playground', state: 'in-progress' })
  })

  it('replaces the Start route when restarting a Guided Course', async () => {
    const { guided, router } = makeControllers()
    guided.currentLesson = course
    const tutorial = new Tutorial(guided, router)

    await tutorial.startLesson(course)

    expect(router.replace).toHaveBeenCalledWith('/project/owner/lesson/start?course=series-1')
    expect(guided.endCurrentLesson).not.toHaveBeenCalled()
  })

  it('reports a cancelled navigation without ending the current course', async () => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: {} },
        { path: '/project/:owner/:name/start', component: {} }
      ]
    })
    await router.push('/')
    router.beforeEach(() => false)
    const { guided } = makeControllers()
    const tutorial = new Tutorial(guided, router)

    await expect(tutorial.startLesson(course)).rejects.toBeInstanceOf(Cancelled)
    expect(guided.endCurrentLesson).not.toHaveBeenCalled()
  })

  it('exits an active Playground Course to its Course Series', async () => {
    const { guided, router } = makeControllers()
    const tutorial = new Tutorial(guided, router)
    tutorial.notifyPlaygroundCourseStarted(course)

    await tutorial.endCurrentLesson()

    expect(guided.endCurrentLesson).not.toHaveBeenCalled()
    expect(router.push).toHaveBeenCalledWith('/tutorials/courses/series-1#lesson-owner/lesson')
  })

  it('replaces Guided learning with a Playground and preserves its series routes', async () => {
    const { guided, router } = makeControllers()
    guided.currentLesson = course
    const tutorial = new Tutorial(guided, router)
    const project = { owner: 'alice', name: 'lesson', courseID: 'series-2' }
    tutorial.notifyPlaygroundCourseStarted(project)
    expect(guided.endCurrentLesson).toHaveBeenCalledOnce()
    expect(tutorial.currentLesson).toMatchObject({ ...project, kind: 'playground' })
    await tutorial.startLesson(project)
    expect(router.replace).toHaveBeenCalledWith('/project/alice/lesson/start?course=series-2')
    await tutorial.endCurrentLesson()
    expect(router.push).toHaveBeenCalledWith('/tutorials/courses/series-2#lesson-alice/lesson')
  })
})

describe('Tutorial initial state', () => {
  it('uses the Guided Tutorial determination for a Guided Course', () => {
    const { guided, router } = makeControllers()
    const tutorial = new Tutorial(guided, router)
    expect(tutorial.isCurrentLessonInInitialState()).toBe(true)

    guided.currentLesson = course
    guided.isCurrentLessonInInitialState.mockReturnValue(false)
    expect(tutorial.isCurrentLessonInInitialState()).toBe(false)
    guided.isCurrentLessonInInitialState.mockReturnValue(true)
    expect(tutorial.isCurrentLessonInInitialState()).toBe(true)
  })

  it('has progress once the current Playground Course reports it, until the course starts again', () => {
    const { guided, router } = makeControllers()
    const tutorial = new Tutorial(guided, router)
    tutorial.notifyPlaygroundCourseStarted(course)
    expect(tutorial.isCurrentLessonInInitialState()).toBe(true)

    tutorial.notifyPlaygroundCourseProgressed({ ...course, owner: 'other-owner' })
    tutorial.notifyPlaygroundCourseCompleted({ ...course, name: 'other-lesson' })
    tutorial.notifyPlaygroundCourseEnded({ ...course, name: 'other-lesson' })
    expect(tutorial.currentLesson).toMatchObject({ ...course, state: CourseState.InProgress })
    expect(tutorial.isCurrentLessonInInitialState()).toBe(true)

    const sameProject = { ...course, courseID: 'other-series' }
    tutorial.notifyPlaygroundCourseProgressed(sameProject)
    expect(tutorial.isCurrentLessonInInitialState()).toBe(false)
    tutorial.notifyPlaygroundCourseCompleted(sameProject)
    expect(tutorial.currentLesson).toMatchObject({ ...course, state: CourseState.Completed })
    expect(tutorial.isCurrentLessonInInitialState()).toBe(false)
    expect(guided.isCurrentLessonInInitialState).not.toHaveBeenCalled()

    tutorial.notifyPlaygroundCourseEnded(sameProject)
    expect(tutorial.currentLesson).toBeNull()
    tutorial.notifyPlaygroundCourseStarted(course)
    expect(tutorial.isCurrentLessonInInitialState()).toBe(true)
  })
})
