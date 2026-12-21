import { enableAutoUnmount, flushPromises, shallowMount } from '@vue/test-utils'
import { defineComponent, ref, type Ref } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { Cancelled } from '@/utils/exception'
import { createI18n } from '@/utils/i18n'
import type { LessonIdentifier } from '@/components/tutorials/tutorial'

const mocks = vi.hoisted(() => {
  const lesson = { id: 'lesson', name: 'lesson', owner: 'alice', displayName: 'First lesson' }
  const course = {
    id: 'course',
    title: 'Course',
    thumbnail: '',
    description: '',
    lessons: ['alice/lesson'],
    units: []
  }
  return {
    signedIn: false,
    startLesson: vi.fn(),
    courseData: null as Ref<{ course: typeof course; lessons: (typeof lesson)[] } | null> | null,
    signIn: vi.fn(),
    confirm: vi.fn(),
    error: vi.fn(),
    lesson,
    course
  }
})

vi.mock('@/components/tutorials/tutorial', () => ({
  useTutorial: () => ({
    startLesson: mocks.startLesson,
    getLessonStartRoute: ({ owner, name, courseID }: LessonIdentifier) =>
      `/project/${owner}/${name}/start?course=${courseID}`
  })
}))
vi.mock('@/stores/user', () => ({
  useSignedIn: () => ({
    get isSignedIn() {
      return mocks.signedIn
    },
    signIn: mocks.signIn
  })
}))
vi.mock('@/stores/course', () => ({
  useCourseWithLessons: () => {
    const data = ref({ course: mocks.course, lessons: [mocks.lesson] })
    mocks.courseData = data
    return {
      data,
      error: ref(null),
      isLoading: ref(false),
      progress: ref({ percentage: 0 })
    }
  }
}))
vi.mock('@/utils/utils', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/utils')>()),
  useAsyncComputed: () => ref(null)
}))
vi.mock('@/components/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/ui')>()),
  useModal: () => vi.fn(),
  useConfirmDialog: () => mocks.confirm,
  useResponsive: () => ref(false),
  useMessage: () => ({ error: mocks.error })
}))
vi.mock('@/components/community/CommunityNavbar.vue', () => ({ default: { template: '<nav />' } }))
vi.mock('@/components/community/footer/CommunityFooter.vue', () => ({ default: { template: '<footer />' } }))
vi.mock('../community/search.vue', () => ({ searchKeywordQueryParamName: 'q' }))

import Course from './course.vue'

enableAutoUnmount(afterEach)

async function openPage(destination: string, lang: 'en' | 'zh' = 'en') {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/tutorials/courses/:courseIdInput', component: Course, props: true },
      { path: '/project/:owner/:name/start', component: { template: '<div />' } }
    ]
  })
  await router.push(destination)
  await router.isReady()
  const page = shallowMount(router.currentRoute.value.matched[0].components!.default, {
    props: router.currentRoute.value.params,
    global: {
      plugins: [createI18n({ lang }), router],
      renderStubDefaultSlot: true,
      mocks: { $t: (message: { en: string }) => message.en },
      stubs: {
        PagedLessonList: defineComponent({
          setup(_props, { slots }) {
            return () => slots.lesson?.({ lesson: mocks.lesson })
          }
        })
      }
    }
  })
  await flushPromises()
  return { router, page }
}

describe('Course authentication', () => {
  beforeEach(() => {
    mocks.startLesson.mockReset()
    mocks.signedIn = false
    mocks.signIn.mockReset().mockResolvedValue(null)
    mocks.confirm.mockReset().mockImplementation(async (options) => options.confirmHandler())
    mocks.error.mockReset()
  })

  it('keeps the list page while requesting sign-in for the selected lesson', async () => {
    const { router, page } = await openPage('/tutorials/courses/course?p=3')
    await page.get('a[href="/project/alice/lesson/start?course=course"]').trigger('click')
    await flushPromises()
    expect(mocks.signIn).toHaveBeenCalledWith('/project/alice/lesson/start?course=course')
    expect(router.currentRoute.value.fullPath).toBe('/tutorials/courses/course?p=3')
  })

  it('keeps the list and pagination when the prompt is cancelled', async () => {
    mocks.confirm.mockRejectedValue(new Cancelled('cancelled'))
    const { router, page } = await openPage('/tutorials/courses/course?p=3')
    await page.get('a[href="/project/alice/lesson/start?course=course"]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.fullPath).toBe('/tutorials/courses/course?p=3')
    expect(mocks.signIn).not.toHaveBeenCalled()
  })

  it('keeps the list when starting sign-in fails', async () => {
    mocks.signIn.mockRejectedValue(new Error('PAR failed'))
    const { router, page } = await openPage('/tutorials/courses/course?p=3')
    await page.get('a[href="/project/alice/lesson/start?course=course"]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.fullPath).toBe('/tutorials/courses/course?p=3')
  })

  it('starts the selected lesson without prompting signed-in learners', async () => {
    mocks.signedIn = true
    const { page } = await openPage('/tutorials/courses/course?p=3')
    await page.get('a[href="/project/alice/lesson/start?course=course"]').trigger('click')
    await flushPromises()
    expect(mocks.startLesson).toHaveBeenCalledWith({ owner: 'alice', name: 'lesson', courseID: 'course' })
    expect(mocks.confirm).not.toHaveBeenCalled()
  })
})

describe('Tutorial page titles', () => {
  beforeEach(() => {
    document.title = 'Previous page - XBuilder'
    mocks.signedIn = true
  })

  it.each(['en', 'zh'] as const)('sets the localized course title in %s', async (lang) => {
    await openPage('/tutorials/courses/course', lang)
    const title = lang === 'en' ? 'Course - Tutorial Course' : 'Course - 课程'
    expect(document.title).toBe(`${title} - XBuilder`)
  })

  it('updates the Tutorial Course title while loading another course', async () => {
    const { page } = await openPage('/tutorials/courses/course')
    mocks.courseData!.value = null
    await page.setProps({ courseIdInput: 'next-course' })
    expect(document.title).toBe('Tutorial Course - XBuilder')
    mocks.courseData!.value = {
      course: { ...mocks.course, id: 'next-course', title: 'Next course' },
      lessons: [mocks.lesson]
    }
    await flushPromises()
    expect(document.title).toBe('Next course - Tutorial Course - XBuilder')
  })
})
