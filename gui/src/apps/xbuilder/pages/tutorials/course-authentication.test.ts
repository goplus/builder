import { enableAutoUnmount, flushPromises, shallowMount } from '@vue/test-utils'
import { defineComponent, ref, type Ref } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { Cancelled } from '@/utils/exception'
import { createI18n } from '@/utils/i18n'
import type { LessonIdentifier } from '@/components/tutorials/tutorial'

const mocks = vi.hoisted(() => {
  const course = { id: 'course', name: 'lesson', owner: 'alice', displayName: 'First course' }
  const series = {
    id: 'series',
    title: 'Series',
    thumbnail: '',
    description: '',
    courses: ['alice/lesson'],
    units: []
  }
  return {
    signedIn: false,
    startLesson: vi.fn(),
    seriesData: null as Ref<{ series: typeof series; courses: (typeof course)[] } | null> | null,
    signIn: vi.fn(),
    confirm: vi.fn(),
    error: vi.fn(),
    course,
    series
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
vi.mock('@/stores/course-series', () => ({
  useSeriesWithCourses: () => {
    const data = ref({ series: mocks.series, courses: [mocks.course] })
    mocks.seriesData = data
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

import TutorialCourse from './course-series.vue'

enableAutoUnmount(afterEach)

async function openPage(destination: string, lang: 'en' | 'zh' = 'en') {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/tutorials/courses/:courseIdInput', component: TutorialCourse, props: true },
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
        PagedCourseList: defineComponent({
          setup(_props, { slots }) {
            return () => slots.course?.({ course: mocks.course })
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

  it('keeps the list page while requesting sign-in for the selected Course', async () => {
    const { router, page } = await openPage('/tutorials/courses/series?p=3')
    await page.get('a[href="/project/alice/lesson/start?course=series"]').trigger('click')
    await flushPromises()
    expect(mocks.signIn).toHaveBeenCalledWith('/project/alice/lesson/start?course=series')
    expect(router.currentRoute.value.fullPath).toBe('/tutorials/courses/series?p=3')
  })

  it('keeps the list and pagination when the prompt is cancelled', async () => {
    mocks.confirm.mockRejectedValue(new Cancelled('cancelled'))
    const { router, page } = await openPage('/tutorials/courses/series?p=3')
    await page.get('a[href="/project/alice/lesson/start?course=series"]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.fullPath).toBe('/tutorials/courses/series?p=3')
    expect(mocks.signIn).not.toHaveBeenCalled()
  })

  it('keeps the list when starting sign-in fails', async () => {
    mocks.signIn.mockRejectedValue(new Error('PAR failed'))
    const { router, page } = await openPage('/tutorials/courses/series?p=3')
    await page.get('a[href="/project/alice/lesson/start?course=series"]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.fullPath).toBe('/tutorials/courses/series?p=3')
  })

  it('starts the selected Course without prompting signed-in learners', async () => {
    mocks.signedIn = true
    const { page } = await openPage('/tutorials/courses/series?p=3')
    await page.get('a[href="/project/alice/lesson/start?course=series"]').trigger('click')
    await flushPromises()
    expect(mocks.startLesson).toHaveBeenCalledWith({ owner: 'alice', name: 'lesson', courseID: 'series' })
    expect(mocks.confirm).not.toHaveBeenCalled()
  })
})

describe('Tutorial page titles', () => {
  beforeEach(() => {
    document.title = 'Previous page - XBuilder'
    mocks.signedIn = true
  })

  it.each(['en', 'zh'] as const)('sets the localized course title in %s', async (lang) => {
    await openPage('/tutorials/courses/series', lang)
    const title = lang === 'en' ? 'Series - Tutorial Course' : 'Series - 课程'
    expect(document.title).toBe(`${title} - XBuilder`)
  })

  it('updates the Tutorial Course title while loading another series', async () => {
    const { page } = await openPage('/tutorials/courses/series')
    mocks.seriesData!.value = null
    await page.setProps({ courseIdInput: 'next-series' })
    expect(document.title).toBe('Tutorial Course - XBuilder')
    mocks.seriesData!.value = {
      series: { ...mocks.series, id: 'next-series', title: 'Next series' },
      courses: [mocks.course]
    }
    await flushPromises()
    expect(document.title).toBe('Next series - Tutorial Course - XBuilder')
  })
})
