import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createI18n } from '@/utils/i18n'
import TutorialCourseSuccessModal from './TutorialCourseSuccessModal.vue'

const mocks = vi.hoisted(() => ({ series: vi.fn(), getProject: vi.fn(), startLesson: vi.fn() }))
vi.mock('@/stores/user', () => ({ useSignedIn: () => ({ username: 'alice' }) }))
vi.mock('@/apis/course-series', () => ({ getTutorialCourse: mocks.series }))
vi.mock('@/apis/project', async (original) => ({
  ...(await original<typeof import('@/apis/project')>()),
  getProject: mocks.getProject
}))
vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('../tutorial', () => ({ useTutorial: () => ({ currentLesson: null, startLesson: mocks.startLesson }) }))
vi.mock('@/components/ui', () => ({
  useMessage: () => ({ error: vi.fn() }),
  UIButton: { template: '<button><slot /></button>' },
  UIError: { template: '<div><slot /></div>' },
  UILoading: { template: '<div>Loading</div>' },
  UIImg: { template: '<img />' },
  UIModal: { template: '<div><slot /></div>' },
  UIModalClose: { template: '<button>Close</button>' }
}))

describe('Guided course completion', () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  afterEach(() => client.clear())

  it('shows completion for the last course with its project title', async () => {
    mocks.series.mockResolvedValue({ id: 'series', courses: ['alice/course'] })
    mocks.getProject.mockResolvedValue({ displayName: 'First lesson' })
    const wrapper = mount(TutorialCourseSuccessModal, {
      props: {
        visible: true,
        course: { courseID: 'series', owner: 'alice', name: 'course' }
      },
      global: {
        plugins: [[VueQueryPlugin, { queryClient: client }], createI18n({ lang: 'en' })],
        directives: { radar: {} }
      }
    })
    try {
      await flushPromises()
      expect(mocks.getProject).toHaveBeenCalledWith('alice', 'course', expect.any(AbortSignal))
      expect(wrapper.text()).toContain('First lesson course completed')
      expect(wrapper.findAll('button').map((button) => button.text())).toEqual(['Close', 'Browse all courses'])
    } finally {
      wrapper.unmount()
    }
  })

  it('follows series title and order changes after the Guided session ends', async () => {
    const project = { owner: 'alice', name: 'lesson-1' }
    const newNext = { owner: 'alice', name: 'new-next-project' }
    mocks.series.mockResolvedValue({ id: 'series', courses: ['alice/lesson-1', 'alice/old-next-project'] })
    mocks.getProject.mockResolvedValue({ ...project, displayName: 'Updated title' })
    const wrapper = mount(TutorialCourseSuccessModal, {
      props: { visible: true, course: { ...project, courseID: 'series' } },
      global: {
        plugins: [[VueQueryPlugin, { queryClient: client }], createI18n({ lang: 'en' })],
        directives: { radar: {} }
      }
    })
    try {
      await flushPromises()
      expect(mocks.getProject).toHaveBeenCalledWith('alice', 'lesson-1', expect.any(AbortSignal))
      mocks.series.mockResolvedValue({
        id: 'series',
        courses: ['alice/old-next-project', 'alice/lesson-1', 'alice/new-next-project']
      })
      await client.invalidateQueries()
      await flushPromises()
      expect(wrapper.text()).toContain('Updated title course completed')
      const next = wrapper.findAll('button').find((button) => button.text() === 'Learn next course')!
      await next.trigger('click')
      await flushPromises()
      expect(mocks.startLesson).toHaveBeenCalledWith({ ...newNext, courseID: 'series' })
    } finally {
      wrapper.unmount()
    }
  })
})
