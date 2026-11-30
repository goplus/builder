import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { defineComponent, ref } from 'vue'
import type { Router } from 'vue-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ActionException } from '@/utils/exception'
import { useProvideReadiness } from '@/utils/readiness'
import { useGuidedTutorialStorage } from '../TutorialRoot.vue'
import type { GuidedCourse } from '@/apis/course'
import type { CourseSeries } from '@/apis/course-series'
import { makeSignedInMock, makeSignedInUser, makeSignedInUserQuery } from '@/stores/user/test'
import type { Copilot, Session, Topic } from '@/components/copilot/copilot'
import { GuidedTutorial, type GuidedTutorialTopic } from './guided-tutorial'

vi.mock('@/stores/user', () => ({ useSignedIn: () => makeSignedInMock(auth, username) }))
enableAutoUnmount(afterEach)

const course = {
  id: 'course',
  owner: 'alice',
  kind: 'guided',
  title: 'First',
  content: { prompt: 'Learn Builder', entrypoint: '' }
} as GuidedCourse
const series = { id: 'series' } as CourseSeries
let tutorial: GuidedTutorial
let replace: ReturnType<typeof vi.fn>
let auth: ReturnType<typeof makeSignedInUserQuery>
let username = ref<string | null>('alice')
let copilot: {
  currentSession: Session | null
  endCurrentSession: ReturnType<typeof vi.fn>
  startSession: ReturnType<typeof vi.fn>
  notifyUserEvent: ReturnType<typeof vi.fn>
  open: ReturnType<typeof vi.fn>
  close: ReturnType<typeof vi.fn>
}

beforeEach(() => {
  sessionStorage.clear()
  auth = makeSignedInUserQuery(null, true)
  username = ref<string | null>('alice')
  copilot = {
    currentSession: null,
    endCurrentSession: vi.fn(),
    startSession: vi.fn().mockResolvedValue(null),
    notifyUserEvent: vi.fn(),
    open: vi.fn(),
    close: vi.fn()
  }
  replace = vi.fn().mockResolvedValue(null)
  mount(
    defineComponent({
      setup() {
        tutorial = new GuidedTutorial(
          copilot as unknown as Copilot,
          { replace } as unknown as Router,
          useProvideReadiness(),
          useGuidedTutorialStorage()
        )
        return () => null
      }
    })
  )
})

describe('Guided Tutorial persistence and identity', () => {
  it.each(['full record', 'id object', 'string'])(
    'restores account storage while user information is loading or failed (format: %s)',
    async (format) => {
      const saved = JSON.stringify({
        __user__: 'alice',
        __value__: format === 'full record' ? course : format === 'id object' ? { id: course.id } : course.id
      })
      sessionStorage.setItem('spx-gui-tutorial-course', saved)
      sessionStorage.setItem(
        'spx-gui-tutorial-series',
        JSON.stringify({ __user__: 'alice', __value__: format === 'string' ? series.id : series })
      )
      expect(tutorial.currentCourse?.id).toBe(course.id)
      auth.error.value = new ActionException(new Error('offline'), { en: 'Failed', zh: '失败' })
      auth.isLoading.value = false
      expect(tutorial.currentCourse?.id).toBe(course.id)
      expect(sessionStorage.getItem('spx-gui-tutorial-course')).toBe(saved)
      auth.error.value = null
      auth.data.value = makeSignedInUser('alice')
      await flushPromises()
      expect(tutorial.currentCourse?.id).toBe(course.id)
    }
  )

  it('starts and persists a course before user information loads', async () => {
    await tutorial.enterCourse(course, series)
    expect(auth.data.value).toBeNull()
    expect(copilot.startSession).toHaveBeenCalledOnce()
    expect(JSON.parse(sessionStorage.getItem('builder-guided-course')!)).toEqual({
      __user__: 'alice',
      __value__: { id: course.id, seriesID: series.id }
    })
  })

  it('starts a standalone course at its entrypoint with the authored prompt and current project title', async () => {
    const project = { id: 'p', owner: 'alice', name: 'my-course', displayName: 'Getting started' }
    const content = { entrypoint: '/editor/alice/sample', prompt: 'Help the learner explore the stage.' }
    await tutorial.enterCourseProject(project, content)
    expect(replace).toHaveBeenCalledWith(content.entrypoint)
    expect(copilot.startSession).toHaveBeenCalledWith(
      expect.objectContaining({
        title: { en: project.displayName, zh: project.displayName },
        description: expect.stringContaining(content.prompt)
      })
    )
    expect(tutorial.currentCourse).toEqual({ ...project, seriesID: null })
    expect(JSON.parse(sessionStorage.getItem('builder-guided-course')!).__value__).toEqual(tutorial.currentCourse)
    tutorial.endCurrentCourse()
    expect(tutorial.currentCourse).toBeNull()
  })

  it.each(['course', 'series'])('ignores a stored legacy %s record with a non-string ID', (invalidRecord) => {
    sessionStorage.setItem(
      'spx-gui-tutorial-course',
      JSON.stringify({ __user__: 'alice', __value__: { id: invalidRecord === 'course' ? 123 : course.id } })
    )
    sessionStorage.setItem(
      'spx-gui-tutorial-series',
      JSON.stringify({ __user__: 'alice', __value__: { id: invalidRecord === 'series' ? 456 : series.id } })
    )
    expect(tutorial.currentCourse).toBeNull()
  })

  it('clears persisted identities when the course ends', async () => {
    await tutorial.enterCourse(course, series)
    tutorial.endCurrentCourse()
    expect(tutorial.currentCourse).toBeNull()
    expect(sessionStorage.getItem('builder-guided-course')).toBeNull()
    expect(sessionStorage.getItem('spx-gui-tutorial-course')).toBeNull()
    expect(sessionStorage.getItem('spx-gui-tutorial-series')).toBeNull()
  })

  it('does not restore another account’s course', async () => {
    await tutorial.enterCourse(course, series)
    username.value = 'bob'
    expect(tutorial.currentCourse).toBeNull()
  })
})

describe('Guided Tutorial initial state', () => {
  const courseTopic: GuidedTutorialTopic = {
    isTutorialTopic: true,
    title: { en: course.title, zh: course.title },
    description: '',
    reactToEvents: true,
    endable: false
  }

  function setSession(userInteracted: boolean, topic: Topic = courseTopic) {
    copilot.currentSession = { topic, userInteracted } as unknown as Session
  }

  it('stays initial without a Copilot session', () => {
    expect(tutorial.isCurrentCourseInInitialState()).toBe(true)
  })

  it('has progress once the learner interacts in the course session', () => {
    setSession(false)
    expect(tutorial.isCurrentCourseInInitialState()).toBe(true)
    setSession(true)
    expect(tutorial.isCurrentCourseInInitialState()).toBe(false)
  })

  it('ignores a Copilot session of another topic', () => {
    setSession(true, { title: { en: 'Chat', zh: '聊天' }, description: '', reactToEvents: false })
    expect(tutorial.isCurrentCourseInInitialState()).toBe(true)
  })
})
