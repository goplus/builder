import { enableAutoUnmount, mount } from '@vue/test-utils'
import { defineComponent, ref } from 'vue'
import type { Router } from 'vue-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useProvideReadiness } from '@/utils/readiness'
import { useGuidedTutorialStorage } from '../TutorialRoot.vue'
import { makeSignedInMock, makeSignedInUserQuery } from '@/stores/user/test'
import type { Copilot, Session, Topic } from '@/components/copilot/copilot'
import { cloudHelpers } from '@/models/common/cloud'
import { GuidedCourseProject } from '@/models/guided-course/project'
import { GuidedTutorial, type GuidedTutorialTopic } from './guided-tutorial'

vi.mock('@/stores/user', () => ({ useSignedIn: () => makeSignedInMock(auth, username) }))
enableAutoUnmount(afterEach)

const course = { id: 'course', name: 'lesson', owner: 'alice', displayName: 'First' }
const content = { prompt: 'Learn Builder', entrypoint: '/explore' }
const series = { id: 'series' }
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
  it('starts and persists a course before user information loads', async () => {
    await tutorial.enterCourseProject(course, content, series.id)
    expect(auth.data.value).toBeNull()
    expect(copilot.startSession).toHaveBeenCalledOnce()
    expect(JSON.parse(sessionStorage.getItem('builder-guided-course-project')!)).toEqual({
      __user__: 'alice',
      __value__: { ...course, seriesID: series.id }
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
    expect(JSON.parse(sessionStorage.getItem('builder-guided-course-project')!).__value__).toEqual(
      tutorial.currentCourse
    )
    tutorial.endCurrentCourse()
    expect(tutorial.currentCourse).toBeNull()
  })

  it('previews adjacent working copies and can return to the original unsaved draft', async () => {
    const draft = {
      ...course,
      title: 'Unsaved title',
      content: { entrypoint: '/explore', prompt: 'Unsaved prompt' },
      seriesID: series.id
    }
    const other = { ...course, id: 'other-id', name: 'other', displayName: 'Saved neighbor' }
    const neighbor = new GuidedCourseProject()
    neighbor.setEntrypoint('/tutorials')
    neighbor.setPrompt('Saved neighbor prompt')
    const serialized = await neighbor.export()
    const load = vi
      .spyOn(cloudHelpers, 'load')
      .mockResolvedValue({ ...serialized, metadata: { ...serialized.metadata, ...other } } as Awaited<
        ReturnType<typeof cloudHelpers.load>
      >)
    try {
      await tutorial.previewCourse(draft)
      await tutorial.previewCourse(draft, other)
      expect(load).toHaveBeenCalledExactlyOnceWith(other.owner, other.name, false)
      expect(copilot.startSession).toHaveBeenLastCalledWith(
        expect.objectContaining({ description: expect.stringContaining('Saved neighbor prompt') })
      )
      expect(tutorial.currentCourse).toMatchObject({ id: other.id, seriesID: series.id, preview: draft })
      await tutorial.previewCourse(draft, course)
      expect(load).toHaveBeenCalledOnce()
      expect(copilot.startSession).toHaveBeenLastCalledWith(
        expect.objectContaining({ description: expect.stringContaining('Unsaved prompt') })
      )
      expect(tutorial.currentCourse).toMatchObject({ id: course.id, displayName: 'Unsaved title', preview: draft })
    } finally {
      load.mockRestore()
      neighbor.dispose()
    }
  })

  it('clears persisted identities when the course ends', async () => {
    await tutorial.enterCourseProject(course, content, series.id)
    tutorial.endCurrentCourse()
    expect(tutorial.currentCourse).toBeNull()
    expect(sessionStorage.getItem('builder-guided-course-project')).toBeNull()
  })

  it('does not restore another account’s course', async () => {
    await tutorial.enterCourseProject(course, content, series.id)
    username.value = 'bob'
    expect(tutorial.currentCourse).toBeNull()
  })
})

describe('Guided Tutorial initial state', () => {
  const courseTopic: GuidedTutorialTopic = {
    isTutorialTopic: true,
    title: { en: course.displayName, zh: course.displayName },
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
