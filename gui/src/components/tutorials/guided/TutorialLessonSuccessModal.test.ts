import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createI18n } from '@/utils/i18n'
import TutorialLessonSuccessModal from './TutorialLessonSuccessModal.vue'

const mocks = vi.hoisted(() => ({ course: vi.fn(), getProject: vi.fn() }))
vi.mock('@/stores/user', () => ({ useSignedIn: () => ({ username: 'alice' }) }))
vi.mock('@/apis/course', () => ({ getCourse: mocks.course }))
vi.mock('@/apis/project', async (original) => ({
  ...(await original<typeof import('@/apis/project')>()),
  getProject: mocks.getProject
}))
vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/components/ui', () => ({
  useMessage: () => ({ error: vi.fn() }),
  UIButton: { template: '<button><slot /></button>' },
  UIError: { template: '<div><slot /></div>' },
  UILoading: { template: '<div>Loading</div>' },
  UIImg: { template: '<img />' },
  UIModalDialog: { template: '<div><slot /></div>' },
  UIModalOverlayClose: { template: '<button>Close</button>' }
}))

describe('Guided lesson completion', () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  afterEach(() => client.clear())

  it('shows completion for the last lesson with its project title', async () => {
    mocks.course.mockResolvedValue({ id: 'course', lessons: ['alice/lesson'] })
    mocks.getProject.mockResolvedValue({ displayName: 'First lesson' })
    const wrapper = mount(TutorialLessonSuccessModal, {
      props: {
        visible: true,
        startLesson: vi.fn(),
        lesson: { courseID: 'course', owner: 'alice', name: 'lesson' }
      },
      global: {
        plugins: [[VueQueryPlugin, { queryClient: client }], createI18n({ lang: 'en' })],
        directives: { radar: {} }
      }
    })
    try {
      await flushPromises()
      expect(mocks.getProject).toHaveBeenCalledWith('alice', 'lesson', expect.any(AbortSignal))
      expect(wrapper.text()).toContain('First lesson lesson completed')
      expect(wrapper.findAll('button').map((button) => button.text())).toEqual(['Close', 'Browse courses'])
    } finally {
      wrapper.unmount()
    }
  })

  it('follows lesson title and order changes after the Guided session ends', async () => {
    const project = { owner: 'alice', name: 'lesson-1' }
    const startLesson = vi.fn()
    const newNext = { owner: 'alice', name: 'new-next-project' }
    mocks.course.mockResolvedValue({ id: 'course', lessons: ['alice/lesson-1', 'alice/old-next-project'] })
    mocks.getProject.mockResolvedValue({ ...project, displayName: 'Updated title' })
    const wrapper = mount(TutorialLessonSuccessModal, {
      props: { visible: true, startLesson, lesson: { ...project, courseID: 'course' } },
      global: {
        plugins: [[VueQueryPlugin, { queryClient: client }], createI18n({ lang: 'en' })],
        directives: { radar: {} }
      }
    })
    try {
      await flushPromises()
      expect(mocks.getProject).toHaveBeenCalledWith('alice', 'lesson-1', expect.any(AbortSignal))
      mocks.course.mockResolvedValue({
        id: 'course',
        lessons: ['alice/old-next-project', 'alice/lesson-1', 'alice/new-next-project']
      })
      await client.invalidateQueries()
      await flushPromises()
      expect(wrapper.text()).toContain('Updated title lesson completed')
      const next = wrapper.findAll('button').find((button) => button.text() === 'Start next lesson')!
      await next.trigger('click')
      await flushPromises()
      expect(startLesson).toHaveBeenCalledWith({ ...newNext, courseID: 'course' })
    } finally {
      wrapper.unmount()
    }
  })
})
