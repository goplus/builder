import { enableAutoUnmount, mount } from '@vue/test-utils'
import { defineComponent, ref } from 'vue'
import type { Router } from 'vue-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useProvideReadiness } from '@/utils/readiness'
import { ProjectType } from '@/apis/project'
import { makeProject } from '@/apis/project-test'
import { fromConfig, fromText } from '@/models/common/file'
import type { Metadata, ProjectSerialized } from '@/models/project'
import { makeSignedInMock, makeSignedInUserQuery } from '@/stores/user/test'
import type { Copilot, Session, Topic } from '@/components/copilot/copilot'
import { useGuidedTutorialStorage } from '../TutorialRoot.vue'
import { GuidedTutorial, type GuidedTutorialTopic } from './guided-tutorial'

vi.mock('@/stores/user', () => ({ useSignedIn: () => makeSignedInMock(auth, username) }))
enableAutoUnmount(afterEach)

const metadata = { id: 'course', name: 'lesson', owner: 'alice', displayName: 'First' }
const series = { id: 'series' }
let courseData: ProjectSerialized<Metadata>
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
  courseData = {
    metadata: {
      ...makeProject(metadata.name),
      ...metadata,
      type: ProjectType.GuidedCourse,
      thumbnail: null,
      aiDescription: null,
      aiDescriptionHash: null
    },
    files: {
      'index.json': fromConfig('index.json', { entrypoint: '/explore' }),
      'prompt.md': fromText('prompt.md', 'Learn Builder')
    }
  }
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
    await tutorial.enterLesson(courseData, series.id, new AbortController().signal)
    expect(auth.data.value).toBeNull()
    expect(copilot.startSession).toHaveBeenCalledOnce()
    expect(JSON.parse(sessionStorage.getItem('builder-guided-course-project')!)).toEqual({
      __user__: 'alice',
      __value__: { owner: metadata.owner, name: metadata.name, courseID: series.id }
    })
  })

  it('starts a course at its entrypoint with the authored prompt and current project title', async () => {
    const entrypoint = '/editor/alice/sample'
    courseData.files['index.json'] = fromConfig('index.json', { entrypoint })
    await tutorial.enterLesson(courseData, series.id, new AbortController().signal)
    expect(replace).toHaveBeenCalledWith(entrypoint)
    expect(copilot.startSession).toHaveBeenCalledWith(
      expect.objectContaining({
        title: { en: metadata.displayName, zh: metadata.displayName },
        description: expect.stringContaining('Learn Builder')
      })
    )
    expect(copilot.startSession.mock.lastCall?.[0].description).toContain(`<course-id>${metadata.id}</course-id>`)
    expect(tutorial.currentLesson).toEqual({ owner: metadata.owner, name: metadata.name, courseID: series.id })
    expect(JSON.parse(sessionStorage.getItem('builder-guided-course-project')!).__value__).toEqual(
      tutorial.currentLesson
    )
    tutorial.endCurrentLesson()
    expect(tutorial.currentLesson).toBeNull()
  })

  it('clears persisted identities when the course ends', async () => {
    await tutorial.enterLesson(courseData, series.id, new AbortController().signal)
    tutorial.endCurrentLesson()
    expect(tutorial.currentLesson).toBeNull()
    expect(sessionStorage.getItem('builder-guided-course-project')).toBeNull()
  })

  it('does not restore another account’s course', async () => {
    await tutorial.enterLesson(courseData, series.id, new AbortController().signal)
    username.value = 'bob'
    expect(tutorial.currentLesson).toBeNull()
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
    expect(tutorial.isCurrentLessonInInitialState()).toBe(true)
  })

  it('has progress once the learner interacts in the course session', () => {
    setSession(false)
    expect(tutorial.isCurrentLessonInInitialState()).toBe(true)
    setSession(true)
    expect(tutorial.isCurrentLessonInInitialState()).toBe(false)
  })

  it('ignores a Copilot session of another topic', () => {
    setSession(true, { title: { en: 'Chat', zh: '聊天' }, description: '', reactToEvents: false })
    expect(tutorial.isCurrentLessonInInitialState()).toBe(true)
  })
})
