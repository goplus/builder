import { enableAutoUnmount, mount } from '@vue/test-utils'
import { defineComponent, ref } from 'vue'
import type { Router } from 'vue-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useProvideReadiness } from '@/utils/readiness'
import { GuidedCourseProject } from '@/models/guided-course/project'
import { useGuidedTutorialStorage } from '../TutorialRoot.vue'
import { makeSignedInMock, makeSignedInUserQuery } from '@/stores/user/test'
import type { Copilot, Session, Topic } from '@/components/copilot/copilot'
import { GuidedTutorial, type GuidedTutorialTopic } from './guided-tutorial'

vi.mock('@/stores/user', () => ({ useSignedIn: () => makeSignedInMock(auth, username) }))
enableAutoUnmount(afterEach)

const metadata = { id: 'course', name: 'lesson', owner: 'alice', displayName: 'First' }
const series = { id: 'series' }
let course: GuidedCourseProject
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
  course = new GuidedCourseProject()
  course.setMetadata(metadata)
  course.setEntrypoint('/explore')
  course.setPrompt('Learn Builder')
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
  it('starts and persists a course before user information loads', async () => {
    await tutorial.enterCourse(course, series.id)
    expect(auth.data.value).toBeNull()
    expect(copilot.startSession).toHaveBeenCalledOnce()
    expect(JSON.parse(sessionStorage.getItem('builder-guided-course-project')!)).toEqual({
      __user__: 'alice',
      __value__: { owner: course.owner, name: course.name, seriesID: series.id }
    })
  })

  it('starts a standalone course at its entrypoint with the authored prompt and current project title', async () => {
    course.setEntrypoint('/editor/alice/sample')
    await tutorial.enterCourse(course)
    expect(replace).toHaveBeenCalledWith(course.entrypoint)
    expect(copilot.startSession).toHaveBeenCalledWith(
      expect.objectContaining({
        title: { en: metadata.displayName, zh: metadata.displayName },
        description: expect.stringContaining(course.prompt)
      })
    )
    expect(copilot.startSession.mock.lastCall?.[0].description).toContain(`<course-id>${metadata.id}</course-id>`)
    expect(tutorial.currentCourse).toEqual({ owner: course.owner, name: course.name, seriesID: null })
    expect(JSON.parse(sessionStorage.getItem('builder-guided-course-project')!).__value__).toEqual(
      tutorial.currentCourse
    )
    tutorial.endCurrentCourse()
    expect(tutorial.currentCourse).toBeNull()
  })

  it('clears persisted identities when the course ends', async () => {
    await tutorial.enterCourse(course, series.id)
    tutorial.endCurrentCourse()
    expect(tutorial.currentCourse).toBeNull()
    expect(sessionStorage.getItem('builder-guided-course-project')).toBeNull()
  })

  it('does not restore another account’s course', async () => {
    await tutorial.enterCourse(course, series.id)
    username.value = 'bob'
    expect(tutorial.currentCourse).toBeNull()
  })
})

describe('Guided Tutorial initial state', () => {
  const courseTopic: GuidedTutorialTopic = {
    isTutorialTopic: true,
    title: { en: metadata.displayName, zh: metadata.displayName },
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
