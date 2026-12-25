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

const metadata = { id: 'lesson', name: 'lesson', owner: 'alice', displayName: 'First' }
const course = { id: 'course' }
let lessonData: ProjectSerialized<Metadata>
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
  lessonData = {
    metadata: {
      ...makeProject(metadata.name),
      ...metadata,
      type: ProjectType.GuidedLesson,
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
  it('uses the local prompt without starting a published lesson or recording progress', async () => {
    const trial = { entrypoint: '/explore', prompt: 'Updated local prompt', title: 'Local lesson' }
    await expect(tutorial.startLocalTrial({ ...trial, entrypoint: '//other.example/path' })).rejects.toThrow()
    expect(copilot.startSession).not.toHaveBeenCalled()
    await tutorial.startLocalTrial(trial)
    expect(replace).toHaveBeenCalledWith(trial.entrypoint)
    const [topic] = copilot.startSession.mock.calls[0]
    expect(topic.description).toContain(trial.prompt)
    expect(topic.description).not.toContain('tutorial-lesson-success')
    expect(topic.endable).toBe(true)
    expect(tutorial.currentLesson).toBeNull()
    expect(sessionStorage.getItem('builder-guided-lesson-project')).toBeNull()
  })

  it('starts and persists a lesson before user information loads', async () => {
    await tutorial.enterLesson(lessonData, course.id, new AbortController().signal)
    expect(auth.data.value).toBeNull()
    expect(copilot.startSession).toHaveBeenCalledOnce()
    expect(JSON.parse(sessionStorage.getItem('builder-guided-lesson-project')!)).toEqual({
      __user__: 'alice',
      __value__: { owner: metadata.owner, name: metadata.name, courseID: course.id }
    })
  })

  it('starts a lesson at its entrypoint with the authored prompt and current project title', async () => {
    const entrypoint = '/editor/alice/sample'
    lessonData.files['index.json'] = fromConfig('index.json', { entrypoint })
    await tutorial.enterLesson(lessonData, course.id, new AbortController().signal)
    expect(replace).toHaveBeenCalledWith(entrypoint)
    expect(copilot.startSession).toHaveBeenCalledWith(
      expect.objectContaining({
        title: { en: metadata.displayName, zh: metadata.displayName },
        description: expect.stringContaining('Learn Builder')
      })
    )
    expect(copilot.startSession.mock.lastCall?.[0].description).toContain(`<lesson-id>${metadata.id}</lesson-id>`)
    expect(tutorial.currentLesson).toEqual({ owner: metadata.owner, name: metadata.name, courseID: course.id })
    expect(JSON.parse(sessionStorage.getItem('builder-guided-lesson-project')!).__value__).toEqual(
      tutorial.currentLesson
    )
    tutorial.endCurrentLesson()
    expect(tutorial.currentLesson).toBeNull()
  })

  it('clears persisted identities when the lesson ends', async () => {
    await tutorial.enterLesson(lessonData, course.id, new AbortController().signal)
    tutorial.endCurrentLesson()
    expect(tutorial.currentLesson).toBeNull()
    expect(sessionStorage.getItem('builder-guided-lesson-project')).toBeNull()
  })

  it('does not restore another account’s lesson', async () => {
    await tutorial.enterLesson(lessonData, course.id, new AbortController().signal)
    username.value = 'bob'
    expect(tutorial.currentLesson).toBeNull()
  })
})

describe('Guided Tutorial initial state', () => {
  const lessonTopic: GuidedTutorialTopic = {
    isTutorialTopic: true,
    title: { en: metadata.displayName, zh: metadata.displayName },
    description: '',
    reactToEvents: true,
    endable: false
  }

  function setSession(userInteracted: boolean, topic: Topic = lessonTopic) {
    copilot.currentSession = { topic, userInteracted } as unknown as Session
  }

  it('stays initial without a Copilot session', () => {
    expect(tutorial.isCurrentLessonInInitialState()).toBe(true)
  })

  it('has progress once the learner interacts in the lesson session', () => {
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
