import { createMemoryHistory, createRouter } from 'vue-router'
import { describe, expect, it, vi } from 'vitest'

import { Cancelled } from '@/utils/exception'

import { Tutorial, type CourseIdentity } from './tutorial'

const course = { id: 'course-1', owner: 'owner', name: 'lesson', displayName: 'Lesson' }
const seriesID = 'series-1'

function makeControllers() {
  return {
    guided: {
      currentCourse: null as CourseIdentity | null,
      endCurrentCourse: vi.fn(),
      enterCourseProject: vi.fn(),
      previewCourse: vi.fn(),
      isCurrentCourseInInitialState: vi.fn().mockReturnValue(true)
    },
    router: { push: vi.fn().mockResolvedValue(undefined), replace: vi.fn().mockResolvedValue(undefined) }
  }
}

describe('Tutorial', () => {
  it('opens the Start page without entering the course', async () => {
    const { guided, router } = makeControllers()
    const tutorial = new Tutorial(guided, router)

    await tutorial.startCourse(course, seriesID)

    expect(router.push).toHaveBeenCalledWith('/project/owner/lesson/start?series=series-1')
    expect(guided.endCurrentCourse).not.toHaveBeenCalled()
  })

  it('replaces the Start route when restarting the current course', async () => {
    const { guided, router } = makeControllers()
    const tutorial = new Tutorial(guided, router)
    tutorial.notifyPlaygroundProjectStarted(course, seriesID)

    await tutorial.startCourse(course, seriesID)

    expect(router.replace).toHaveBeenCalledWith('/project/owner/lesson/start?series=series-1')
    expect(router.push).not.toHaveBeenCalled()
    expect(tutorial.currentCourse?.id).toBe(course.id)
  })

  it('replaces the Start route when restarting a Guided Course', async () => {
    const { guided, router } = makeControllers()
    guided.currentCourse = { ...course, seriesID }
    const tutorial = new Tutorial(guided, router)

    await tutorial.startCourse(course, seriesID)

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

    await expect(tutorial.startCourse(course, seriesID)).rejects.toBeInstanceOf(Cancelled)
    expect(guided.endCurrentCourse).not.toHaveBeenCalled()
  })

  it('exits an active Playground Course to its Course Series', async () => {
    const { guided, router } = makeControllers()
    const tutorial = new Tutorial(guided, router)
    tutorial.notifyPlaygroundProjectStarted(course, seriesID)

    await tutorial.endCurrentCourse()

    expect(guided.endCurrentCourse).not.toHaveBeenCalled()
    expect(router.push).toHaveBeenCalledWith('/course-series/series-1#course-owner/lesson')
  })

  it('replaces Guided learning with a standalone Playground and uses its project routes', async () => {
    const { guided, router } = makeControllers()
    guided.currentCourse = { ...course, seriesID }
    const tutorial = new Tutorial(guided, router)
    const project = { id: 'p', owner: 'alice', name: 'lesson', displayName: 'Lesson' }
    tutorial.notifyPlaygroundProjectStarted(project)
    expect(guided.endCurrentCourse).toHaveBeenCalledOnce()
    expect(tutorial.currentCourse).toMatchObject({ ...project, kind: 'playground', seriesID: null })
    await tutorial.restartCurrentCourse()
    expect(router.replace).toHaveBeenCalledWith('/project/alice/lesson/start')
    await tutorial.endCurrentCourse()
    expect(router.push).toHaveBeenCalledWith('/project/alice/lesson')
  })
})

describe('Tutorial initial state', () => {
  it('uses the Guided Tutorial determination for a Guided Course', () => {
    const { guided, router } = makeControllers()
    const tutorial = new Tutorial(guided, router)
    expect(tutorial.isCurrentCourseInInitialState()).toBe(true)

    guided.currentCourse = { ...course, seriesID }
    guided.isCurrentCourseInInitialState.mockReturnValue(false)
    expect(tutorial.isCurrentCourseInInitialState()).toBe(false)
    guided.isCurrentCourseInInitialState.mockReturnValue(true)
    expect(tutorial.isCurrentCourseInInitialState()).toBe(true)
  })

  it('has progress once the current Playground Course reports it, until the course starts again', () => {
    const { guided, router } = makeControllers()
    const tutorial = new Tutorial(guided, router)
    tutorial.notifyPlaygroundProjectStarted(course, seriesID)
    expect(tutorial.isCurrentCourseInInitialState()).toBe(true)

    tutorial.notifyPlaygroundCourseProgressed('course-2')
    expect(tutorial.isCurrentCourseInInitialState()).toBe(true)
    tutorial.notifyPlaygroundCourseProgressed('course-1')
    expect(tutorial.isCurrentCourseInInitialState()).toBe(false)
    tutorial.notifyPlaygroundCourseCompleted('course-1')
    expect(tutorial.isCurrentCourseInInitialState()).toBe(false)
    expect(guided.isCurrentCourseInInitialState).not.toHaveBeenCalled()

    tutorial.notifyPlaygroundCourseEnded('course-1')
    tutorial.notifyPlaygroundProjectStarted(course, seriesID)
    expect(tutorial.isCurrentCourseInInitialState()).toBe(true)
  })
})
