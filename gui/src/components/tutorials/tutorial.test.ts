import { createMemoryHistory, createRouter } from 'vue-router'
import { describe, expect, it, vi } from 'vitest'

import { Cancelled } from '@/utils/exception'

import { CourseState, Tutorial, type CourseIdentifier } from './tutorial'

const course = { owner: 'owner', name: 'lesson', seriesID: 'series-1' }

function makeControllers() {
  return {
    guided: {
      currentCourse: null as CourseIdentifier | null,
      endCurrentCourse: vi.fn(),
      enterCourse: vi.fn(),
      isCurrentCourseInInitialState: vi.fn().mockReturnValue(true)
    },
    router: { push: vi.fn().mockResolvedValue(undefined), replace: vi.fn().mockResolvedValue(undefined) }
  }
}

describe('Tutorial', () => {
  it('opens the Start page without entering the course', async () => {
    const { guided, router } = makeControllers()
    const tutorial = new Tutorial(guided, router)

    await tutorial.startCourse(course)

    expect(router.push).toHaveBeenCalledWith('/project/owner/lesson/start?series=series-1')
    expect(guided.endCurrentCourse).not.toHaveBeenCalled()
  })

  it('replaces the Start route when restarting the current course', async () => {
    const { guided, router } = makeControllers()
    const tutorial = new Tutorial(guided, router)
    tutorial.notifyPlaygroundCourseStarted(course)

    await tutorial.startCourse(course)

    expect(router.replace).toHaveBeenCalledWith('/project/owner/lesson/start?series=series-1')
    expect(router.push).not.toHaveBeenCalled()
    expect(tutorial.currentCourse).toEqual({ ...course, kind: 'playground', state: 'in-progress' })
  })

  it('replaces the Start route when restarting a Guided Course', async () => {
    const { guided, router } = makeControllers()
    guided.currentCourse = course
    const tutorial = new Tutorial(guided, router)

    await tutorial.startCourse(course)

    expect(router.replace).toHaveBeenCalledWith('/project/owner/lesson/start?series=series-1')
    expect(guided.endCurrentCourse).not.toHaveBeenCalled()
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

    await expect(tutorial.startCourse(course)).rejects.toBeInstanceOf(Cancelled)
    expect(guided.endCurrentCourse).not.toHaveBeenCalled()
  })

  it('exits an active Playground Course to its Course Series', async () => {
    const { guided, router } = makeControllers()
    const tutorial = new Tutorial(guided, router)
    tutorial.notifyPlaygroundCourseStarted(course)

    await tutorial.endCurrentCourse()

    expect(guided.endCurrentCourse).not.toHaveBeenCalled()
    expect(router.push).toHaveBeenCalledWith('/course-series/series-1#course-owner/lesson')
  })

  it('replaces Guided learning with a Playground and preserves its series routes', async () => {
    const { guided, router } = makeControllers()
    guided.currentCourse = course
    const tutorial = new Tutorial(guided, router)
    const project = { owner: 'alice', name: 'lesson', seriesID: 'series-2' }
    tutorial.notifyPlaygroundCourseStarted(project)
    expect(guided.endCurrentCourse).toHaveBeenCalledOnce()
    expect(tutorial.currentCourse).toMatchObject({ ...project, kind: 'playground' })
    await tutorial.startCourse(project)
    expect(router.replace).toHaveBeenCalledWith('/project/alice/lesson/start?series=series-2')
    await tutorial.endCurrentCourse()
    expect(router.push).toHaveBeenCalledWith('/course-series/series-2#course-alice/lesson')
  })
})

describe('Tutorial initial state', () => {
  it('uses the Guided Tutorial determination for a Guided Course', () => {
    const { guided, router } = makeControllers()
    const tutorial = new Tutorial(guided, router)
    expect(tutorial.isCurrentCourseInInitialState()).toBe(true)

    guided.currentCourse = course
    guided.isCurrentCourseInInitialState.mockReturnValue(false)
    expect(tutorial.isCurrentCourseInInitialState()).toBe(false)
    guided.isCurrentCourseInInitialState.mockReturnValue(true)
    expect(tutorial.isCurrentCourseInInitialState()).toBe(true)
  })

  it('has progress once the current Playground Course reports it, until the course starts again', () => {
    const { guided, router } = makeControllers()
    const tutorial = new Tutorial(guided, router)
    tutorial.notifyPlaygroundCourseStarted(course)
    expect(tutorial.isCurrentCourseInInitialState()).toBe(true)

    tutorial.notifyPlaygroundCourseProgressed({ ...course, owner: 'other-owner' })
    tutorial.notifyPlaygroundCourseCompleted({ ...course, name: 'other-lesson' })
    tutorial.notifyPlaygroundCourseEnded({ ...course, name: 'other-lesson' })
    expect(tutorial.currentCourse).toMatchObject({ ...course, state: CourseState.InProgress })
    expect(tutorial.isCurrentCourseInInitialState()).toBe(true)

    const sameProject = { ...course, seriesID: 'other-series' }
    tutorial.notifyPlaygroundCourseProgressed(sameProject)
    expect(tutorial.isCurrentCourseInInitialState()).toBe(false)
    tutorial.notifyPlaygroundCourseCompleted(sameProject)
    expect(tutorial.currentCourse).toMatchObject({ ...course, state: CourseState.Completed })
    expect(tutorial.isCurrentCourseInInitialState()).toBe(false)
    expect(guided.isCurrentCourseInInitialState).not.toHaveBeenCalled()

    tutorial.notifyPlaygroundCourseEnded(sameProject)
    expect(tutorial.currentCourse).toBeNull()
    tutorial.notifyPlaygroundCourseStarted(course)
    expect(tutorial.isCurrentCourseInInitialState()).toBe(true)
  })
})
