import { enableAutoUnmount, flushPromises, shallowMount } from '@vue/test-utils'
import { computed, defineComponent, ref, watch, type Ref } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { promiseForSignal } from '@/utils/disposable'
import { Cancelled } from '@/utils/exception'
import { createI18n } from '@/utils/i18n'

const mocks = vi.hoisted(() => ({
  signedIn: false,
  courseData: null as Ref<{ id: string; kind: string; title: string } | null> | null,
  seriesData: null as Ref<{
    id: string
    title: string
    thumbnail: string
    description: string
    courseIDs: string[]
  } | null> | null,
  signIn: vi.fn(),
  confirm: vi.fn(),
  enter: vi.fn(),
  start: vi.fn(),
  load: vi.fn(),
  notifyStarted: vi.fn(),
  error: vi.fn(),
  course: { id: 'course', title: 'First course', kind: 'guided' as 'guided' | 'playground' },
  series: { id: 'series', title: 'Series', thumbnail: '', description: '', courseIDs: ['course'], units: [] }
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
  useCourse: (courseID: () => string) => {
    const data = ref<typeof mocks.course | null>(mocks.course)
    watch(courseID, () => (data.value = null), { flush: 'sync' })
    mocks.courseData = data
    return {
      data,
      error: ref(null),
      isLoading: ref(false),
      progress: ref({ percentage: 0 })
    }
  }
}))
vi.mock('@/stores/course-series', () => ({
  useSeriesWithCourses: () => {
    const data = ref<typeof mocks.series | null>(mocks.series)
    mocks.seriesData = data
    return {
      data: computed(() => (data.value == null ? null : { series: data.value, courses: [mocks.course] })),
      error: ref(null),
      isLoading: ref(false),
      progress: ref({ percentage: 0 })
    }
  },
  useSeries: () => {
    const data = ref(mocks.series)
    mocks.seriesData = data
    return {
      data,
      error: ref(null),
      isLoading: ref(false),
      progress: ref({ percentage: 0 })
    }
  },
  useSeriesCourses: () => {
    return {
      data: ref([mocks.course]),
      error: ref(null),
      isLoading: ref(false),
      progress: ref({ percentage: 0 })
    }
  }
}))
vi.mock('@/apis/course-series', () => ({ getCourseSeries: async () => mocks.series }))
vi.mock('@/apis/course', () => ({ listCourses: async () => ({ data: [mocks.course], total: 30 }) }))
vi.mock('@/models/tutorial/project', () => ({ TutorialProject: { load: mocks.load } }))
vi.mock('@/components/tutorials/tutorial', () => ({
  useTutorial: () => ({
    enterCourse: mocks.enter,
    startCourse: mocks.start,
    getCourseStartRoute: (series: string, course: string) => `/course/${series}/${course}/start`,
    notifyPlaygroundCourseStarted: mocks.notifyStarted,
    notifyPlaygroundCourseEnded: vi.fn()
  })
}))
vi.mock('@/utils/utils', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/utils')>()),
  useAsyncComputed: () => ref(null)
}))
vi.mock('@/components/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/ui')>()),
  useModal: (component: unknown) => (component === UIConfirmDialog ? mocks.confirm : vi.fn()),
  useResponsive: () => ref(false),
  useMessage: () => ({ error: mocks.error })
}))
vi.mock('@/components/tutorials/playground/CoursePlayground.vue', () => ({
  default: { name: 'CoursePlaygroundStub', props: ['projectQueryRet'], template: '<div>Playground</div>' }
}))
vi.mock('@/components/community/CommunityNavbar.vue', () => ({ default: { template: '<nav />' } }))
vi.mock('@/components/community/footer/CommunityFooter.vue', () => ({ default: { template: '<footer />' } }))
vi.mock('../community/search.vue', () => ({ searchKeywordQueryParamName: 'q' }))

import { UIConfirmDialog } from '@/components/ui'
import PlaygroundComponent from '@/components/tutorials/playground/CoursePlayground.vue'
import CourseStart from './course-start.vue'
import CoursePlayground from './course-playground.vue'
import CourseSeries from './course-series.vue'

enableAutoUnmount(afterEach)

async function openPage(destination: string, lang: 'en' | 'zh' = 'en') {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/course-series/:courseSeriesIdInput', component: CourseSeries, props: true },
      { path: '/course/:courseSeriesIdInput/:courseIdInput/start', component: CourseStart, props: true },
      {
        path: '/course/:courseSeriesIdInput/:courseIdInput/playground/:inPlaygroundPath*',
        component: CoursePlayground,
        props: true
      }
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
    mocks.signedIn = false
    mocks.course.kind = 'guided'
    mocks.signIn.mockReset().mockResolvedValue(null)
    mocks.confirm.mockReset().mockImplementation(async (options) => options.confirmHandler())
    mocks.enter.mockReset()
    mocks.start.mockReset()
    mocks.load.mockReset().mockResolvedValue({ config: {}, disposeOnSignal: vi.fn() })
    mocks.notifyStarted.mockReset()
    mocks.error.mockReset()
  })

  it('keeps the list page while requesting sign-in for the selected Course', async () => {
    const { router, page } = await openPage('/course-series/series?p=3')
    await page.get('a[href="/course/series/course/start"]').trigger('click')
    await flushPromises()
    expect(mocks.signIn).toHaveBeenCalledWith({
      returnTo: '/course/series/course/start',
      fallbackTo: '/course-series/series#course-course',
      signal: expect.any(AbortSignal)
    })
    expect(router.currentRoute.value.fullPath).toBe('/course-series/series?p=3')
    expect(mocks.start).not.toHaveBeenCalled()
  })

  it('keeps the list and pagination when the prompt is cancelled', async () => {
    mocks.confirm.mockRejectedValue(new Cancelled('cancelled'))
    const { router, page } = await openPage('/course-series/series?p=3')
    await page.get('a[href="/course/series/course/start"]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.fullPath).toBe('/course-series/series?p=3')
    expect(mocks.signIn).not.toHaveBeenCalled()
    expect(mocks.start).not.toHaveBeenCalled()
  })

  it('abandons sign-in when leaving the list while waiting for PAR', async () => {
    mocks.signIn.mockImplementation(({ signal }) => promiseForSignal(signal))
    const { page } = await openPage('/course-series/series?p=3')
    await page.get('a[href="/course/series/course/start"]').trigger('click')
    page.unmount()
    await flushPromises()
    expect(mocks.signIn.mock.calls[0][0].signal.aborted).toBe(true)
    expect(mocks.start).not.toHaveBeenCalled()
    expect(mocks.error).not.toHaveBeenCalled()
  })

  it('keeps the list when starting sign-in fails', async () => {
    mocks.signIn.mockRejectedValue(new Error('PAR failed'))
    const { router, page } = await openPage('/course-series/series?p=3')
    await page.get('a[href="/course/series/course/start"]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.fullPath).toBe('/course-series/series?p=3')
    expect(mocks.start).not.toHaveBeenCalled()
  })

  it('starts the selected Course without prompting signed-in learners', async () => {
    mocks.signedIn = true
    const { page } = await openPage('/course-series/series?p=3')
    await page.get('a[href="/course/series/course/start"]').trigger('click')
    await flushPromises()
    expect(mocks.start).toHaveBeenCalledWith('series', 'course')
    expect(mocks.confirm).not.toHaveBeenCalled()
  })

  it.each(['/course/series/course/start', '/course/series/course/playground/sprites/Lita/code?mode=edit#code'])(
    'protects direct entry %s before starting a runtime',
    async (destination) => {
      const { router } = await openPage(destination)
      expect(mocks.signIn).toHaveBeenCalledWith({
        fallbackTo: '/course-series/series#course-course',
        signal: expect.any(AbortSignal)
      })
      expect(router.currentRoute.value.fullPath).toBe(destination)
      expect(mocks.enter).not.toHaveBeenCalled()
      expect(mocks.load).not.toHaveBeenCalled()
    }
  )

  it.each(['/course/series/course/start', '/course/series/course/playground'])(
    'shows the existing query error when sign-in cannot start at %s',
    async (destination) => {
      mocks.signIn.mockRejectedValue(new Error('PAR failed'))
      const { router, page } = await openPage(destination)
      expect(router.currentRoute.value.fullPath).toBe(destination)
      if (destination.endsWith('/playground')) {
        expect(page.findComponent(PlaygroundComponent).props('projectQueryRet').error.value).not.toBeNull()
      } else {
        expect(page.findComponent({ name: 'UIError' }).exists()).toBe(true)
      }
      expect(mocks.enter).not.toHaveBeenCalled()
      expect(mocks.load).not.toHaveBeenCalled()
    }
  )

  it.each(['guided', 'playground'] as const)('enters a signed-in %s Course through Start', async (kind) => {
    mocks.course.kind = kind
    mocks.signedIn = true
    await openPage('/course/series/course/start')
    expect(mocks.enter).toHaveBeenCalledWith(mocks.course, mocks.series)
    expect(mocks.signIn).not.toHaveBeenCalled()
  })

  it('loads a signed-in Playground on direct navigation', async () => {
    mocks.course.kind = 'playground'
    mocks.signedIn = true
    await openPage('/course/series/course/playground')
    expect(mocks.load).toHaveBeenCalledWith(mocks.course)
    expect(mocks.notifyStarted).toHaveBeenCalled()
    expect(mocks.signIn).not.toHaveBeenCalled()
  })
})

describe('Tutorial page titles', () => {
  beforeEach(() => {
    document.title = 'Previous page - XBuilder'
    mocks.signedIn = true
    mocks.course.kind = 'playground'
    mocks.load.mockReset().mockResolvedValue({ config: {}, disposeOnSignal: vi.fn() })
  })

  it.each(['en', 'zh'] as const)('sets localized titles across Tutorial routes in %s', async (lang) => {
    for (const [path, title] of [
      ['/course-series/series', lang === 'en' ? 'Series - Course Series' : 'Series - 课程系列'],
      ['/course/series/course/start', lang === 'en' ? 'First course - Course' : 'First course - 课程'],
      ['/course/series/course/playground', lang === 'en' ? 'First course - Course' : 'First course - 课程']
    ]) {
      const { page } = await openPage(path, lang)
      expect(document.title).toBe(`${title} - XBuilder`)
      page.unmount()
    }
  })

  it('updates the Course Series title while loading another series', async () => {
    const { page } = await openPage('/course-series/series')
    mocks.seriesData!.value = null
    await page.setProps({ courseSeriesIdInput: 'next-series' })
    expect(document.title).toBe('Course Series - XBuilder')
    mocks.seriesData!.value = { ...mocks.series, id: 'next-series', title: 'Next series' }
    await flushPromises()
    expect(document.title).toBe('Next series - Course Series - XBuilder')
  })

  it('updates the Start title when Course data arrives', async () => {
    const { page } = await openPage('/course/series/course/start')
    mocks.courseData!.value = null
    await page.setProps({ courseIdInput: 'next' })
    expect(document.title).toBe('Course - XBuilder')
    mocks.courseData!.value = { ...mocks.course, id: 'next', title: 'Next course' }
    await flushPromises()
    expect(document.title).toBe('Next course - Course - XBuilder')
  })

  it('clears the learning title while preparing another Course', async () => {
    const { page } = await openPage('/course/series/course/playground')
    mocks.load.mockImplementation(() => new Promise(() => {}))
    await page.setProps({ courseIdInput: 'next' })
    expect(document.title).toBe('Course - XBuilder')
  })
})
