import { createMemoryHistory, createRouter } from 'vue-router'
import { describe, expect, it, vi } from 'vitest'

import { Cancelled } from '@/utils/exception'
import { makeSignedInMock } from '@/stores/user/test'
import { CloudStorage } from '@/stores/cloud'

import { LessonState, Tutorial, type LessonIdentifier } from './tutorial'

const lesson = { owner: 'owner', name: 'lesson', courseID: 'course-1' }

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

const cloudStorage = new CloudStorage(makeSignedInMock('alice'))

describe('Tutorial', () => {
  it('opens the Start page without entering the lesson', async () => {
    const { guided, router } = makeControllers()
    const tutorial = new Tutorial(guided, router, cloudStorage)

    await tutorial.startLesson(lesson)

    expect(router.push).toHaveBeenCalledWith('/project/owner/lesson/start?course=course-1')
    expect(guided.endCurrentLesson).not.toHaveBeenCalled()
  })

  it('replaces the Start route when restarting the current lesson', async () => {
    const { guided, router } = makeControllers()
    const tutorial = new Tutorial(guided, router, cloudStorage)
    tutorial.notifyPlaygroundLessonStarted(lesson)

    await tutorial.startLesson(lesson)

    expect(router.replace).toHaveBeenCalledWith('/project/owner/lesson/start?course=course-1')
    expect(router.push).not.toHaveBeenCalled()
    expect(tutorial.currentLesson).toEqual({ ...lesson, kind: 'playground', state: 'in-progress' })
  })

  it('replaces the Start route when restarting a Guided lesson', async () => {
    const { guided, router } = makeControllers()
    guided.currentLesson = lesson
    const tutorial = new Tutorial(guided, router, cloudStorage)

    await tutorial.startLesson(lesson)

    expect(router.replace).toHaveBeenCalledWith('/project/owner/lesson/start?course=course-1')
    expect(guided.endCurrentLesson).not.toHaveBeenCalled()
  })

  it('reports a cancelled navigation without ending the current lesson', async () => {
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
    const tutorial = new Tutorial(guided, router, cloudStorage)

    await expect(tutorial.startLesson(lesson)).rejects.toBeInstanceOf(Cancelled)
    expect(guided.endCurrentLesson).not.toHaveBeenCalled()
  })

  it('exits an active Playground lesson to its course page', async () => {
    const { guided, router } = makeControllers()
    const tutorial = new Tutorial(guided, router, cloudStorage)
    tutorial.notifyPlaygroundLessonStarted(lesson)

    await tutorial.endCurrentLesson()

    expect(guided.endCurrentLesson).not.toHaveBeenCalled()
    expect(router.push).toHaveBeenCalledWith('/tutorials/courses/course-1#lesson-owner/lesson')
  })

  it('replaces Guided learning with a Playground and preserves its course routes', async () => {
    const { guided, router } = makeControllers()
    guided.currentLesson = lesson
    const tutorial = new Tutorial(guided, router, cloudStorage)
    const project = { owner: 'alice', name: 'lesson', courseID: 'course-2' }
    tutorial.notifyPlaygroundLessonStarted(project)
    expect(guided.endCurrentLesson).toHaveBeenCalledOnce()
    expect(tutorial.currentLesson).toMatchObject({ ...project, kind: 'playground' })
    await tutorial.startLesson(project)
    expect(router.replace).toHaveBeenCalledWith('/project/alice/lesson/start?course=course-2')
    await tutorial.endCurrentLesson()
    expect(router.push).toHaveBeenCalledWith('/tutorials/courses/course-2#lesson-alice/lesson')
  })
})

describe('Tutorial initial state', () => {
  it('uses the Guided Tutorial determination for a Guided lesson', () => {
    const { guided, router } = makeControllers()
    const tutorial = new Tutorial(guided, router, cloudStorage)
    expect(tutorial.isCurrentLessonInInitialState()).toBe(true)

    guided.currentLesson = lesson
    guided.isCurrentLessonInInitialState.mockReturnValue(false)
    expect(tutorial.isCurrentLessonInInitialState()).toBe(false)
    guided.isCurrentLessonInInitialState.mockReturnValue(true)
    expect(tutorial.isCurrentLessonInInitialState()).toBe(true)
  })

  it('has progress once the current Playground lesson reports it, until the lesson starts again', () => {
    const { guided, router } = makeControllers()
    const tutorial = new Tutorial(guided, router, cloudStorage)
    tutorial.notifyPlaygroundLessonStarted(lesson)
    expect(tutorial.isCurrentLessonInInitialState()).toBe(true)

    tutorial.notifyPlaygroundLessonProgressed({ ...lesson, owner: 'other-owner' })
    tutorial.notifyPlaygroundLessonCompleted({ ...lesson, name: 'other-lesson' })
    tutorial.notifyPlaygroundLessonEnded({ ...lesson, name: 'other-lesson' })
    expect(tutorial.currentLesson).toMatchObject({ ...lesson, state: LessonState.InProgress })
    expect(tutorial.isCurrentLessonInInitialState()).toBe(true)

    const sameProject = { ...lesson, courseID: 'other-course' }
    tutorial.notifyPlaygroundLessonProgressed(sameProject)
    expect(tutorial.isCurrentLessonInInitialState()).toBe(false)
    tutorial.notifyPlaygroundLessonCompleted(sameProject)
    expect(tutorial.currentLesson).toMatchObject({ ...lesson, state: LessonState.Completed })
    expect(tutorial.isCurrentLessonInInitialState()).toBe(false)
    expect(guided.isCurrentLessonInInitialState).not.toHaveBeenCalled()

    tutorial.notifyPlaygroundLessonEnded(sameProject)
    expect(tutorial.currentLesson).toBeNull()
    tutorial.notifyPlaygroundLessonStarted(lesson)
    expect(tutorial.isCurrentLessonInInitialState()).toBe(true)
  })
})
