import { ref } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setupPageTests, mountPages, makeProject } from '@/apps/xbuilder/pages/test'
import { ProjectType } from '@/apis/project'
import * as courseSeriesApis from '@/apis/course-series'

const responsive = vi.hoisted(() => ({ large: null as ReturnType<typeof ref<boolean>> | null }))
vi.mock('@/components/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/ui')>()),
  useResponsive: () => responsive.large
}))
beforeEach(() => {
  responsive.large = ref(false)
})

function makeCourse(id: string, displayName: string) {
  return { ...makeProject('project-' + id), id, displayName, type: ProjectType.GuidedCourse }
}

function mockSeriesProjects(courses: ReturnType<typeof makeCourse>[]) {
  vi.mocked(courseSeriesApis.listAllCourseSeriesCourses).mockResolvedValue(courses)
  return courses.map(({ owner, name }) => owner + '/' + name)
}

describe('course series', () => {
  setupPageTests()

  it('lists a series divided into units by unit, from the whole list of its courses', async () => {
    const series = await courseSeriesApis.getCourseSeries('space')
    vi.mocked(courseSeriesApis.getCourseSeries).mockResolvedValue({
      ...series,
      courses: mockSeriesProjects([makeCourse('first-flight', 'First flight'), makeCourse('landing', 'Landing')]),
      units: [
        { id: 'basics', title: 'Basics', courses: ['alice/project-first-flight'] },
        { id: 'arrival', title: 'Arrival', courses: ['alice/project-landing'] }
      ]
    })
    const { wrapper, router } = await mountPages('/course-series/space?unit=2')

    await vi.waitFor(() => expect(wrapper.text()).toContain('Arrival'))
    expect(wrapper.get('a[href="/project/alice/project-landing/start?series=space"]').text()).toContain('Landing')
    expect(wrapper.find('a[href="/project/alice/project-first-flight/start?series=space"]').exists()).toBe(false)
    expect(router.currentRoute.value.fullPath).toBe('/course-series/space?unit=2')
    expect(courseSeriesApis.getCourseSeries).toHaveBeenCalledWith('space', expect.any(AbortSignal))
  })

  it('locates a course after series data loads, then lets the learner change units', async () => {
    const original = await courseSeriesApis.getCourseSeries('space')
    let finish!: (series: typeof original) => void
    vi.mocked(courseSeriesApis.getCourseSeries).mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
    const { wrapper, router } = await mountPages('/course-series/space#course-alice/project-landing')
    expect(router.currentRoute.value.hash).toBe('#course-alice/project-landing')
    finish({
      ...original,
      courses: mockSeriesProjects([makeCourse('first-flight', 'First flight'), makeCourse('landing', 'Landing')]),
      units: [
        { id: 'basics', title: 'Basics', courses: ['alice/project-first-flight'] },
        { id: 'arrival', title: 'Arrival', courses: ['alice/project-landing'] }
      ]
    })
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/course-series/space?unit=2'))
    expect(wrapper.text()).toContain('Landing')
    await router.push('/course-series/space?unit=1')
    await vi.waitFor(() => expect(wrapper.text()).toContain('First flight'))
    expect(router.currentRoute.value.query.unit).toBe('1')
  })

  it('locates an ungrouped course on its page and consumes the hash', async () => {
    const courses = Array.from({ length: 21 }, (_, i) => makeCourse(String(i), 'Lesson ' + i))
    const series = await courseSeriesApis.getCourseSeries('space')
    vi.mocked(courseSeriesApis.getCourseSeries).mockResolvedValue({
      ...series,
      courses: mockSeriesProjects(courses),
      units: []
    })
    const { wrapper, router } = await mountPages('/course-series/space#course-alice/project-20')
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/course-series/space?p=3'))
    await vi.waitFor(() => expect(wrapper.text()).toContain('Lesson 20'))
    await router.push('/course-series/space?p=1')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Lesson 0'))
    expect(router.currentRoute.value.query.p).toBe('1')
  })

  it('shows the default list when the linked course is no longer in the series', async () => {
    const { wrapper, router } = await mountPages('/course-series/space#course-alice/project-deleted')
    await vi.waitFor(() => expect(router.currentRoute.value.hash).toBe(''))
    await vi.waitFor(() => expect(wrapper.text()).toContain('First flight'))
    expect(router.currentRoute.value.fullPath).toBe('/course-series/space')
  })

  it('clears the previous series title and links while a reused page loads a different series', async () => {
    const original = await courseSeriesApis.getCourseSeries('space')
    vi.mocked(courseSeriesApis.getCourseSeries).mockResolvedValue({
      ...original,
      title: 'Series A',
      courses: mockSeriesProjects([makeCourse('a', 'Lesson A')])
    })
    const { wrapper, router } = await mountPages('/course-series/space')
    await vi.waitFor(() =>
      expect(wrapper.find('a[href="/project/alice/project-a/start?series=space"]').exists()).toBe(true)
    )
    let fail!: (error: Error) => void
    vi.mocked(courseSeriesApis.getCourseSeries).mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          fail = reject
        })
    )
    await router.push('/course-series/B')
    await vi.waitFor(() => expect(fail).toBeTypeOf('function'))
    expect(document.title).toBe('Course Series - XBuilder')
    expect(wrapper.text()).not.toContain('Series A')
    expect(wrapper.find('a[href="/project/alice/project-a/start?series=space"]').exists()).toBe(false)
    fail(new Error('B unavailable'))
    await vi.waitFor(() => expect(wrapper.text()).toContain('Failed to load course series'))
    expect(wrapper.text()).not.toContain('Series A')
    expect(wrapper.find('a[href="/project/alice/project-a/start?series=space"]').exists()).toBe(false)
    vi.mocked(courseSeriesApis.getCourseSeries).mockResolvedValue({
      ...original,
      id: 'B',
      title: 'Series B',
      courses: mockSeriesProjects([makeCourse('b', 'Lesson B')])
    })
    await wrapper
      .findAll('button')
      .find((button) => button.text() === 'Retry')!
      .trigger('click')
    await vi.waitFor(() =>
      expect(wrapper.find('a[href="/project/alice/project-b/start?series=B"]').exists()).toBe(true)
    )
    expect(document.title).toBe('Series B - Course Series - XBuilder')
  })

  it('lists a series not divided a page at a time', async () => {
    const { wrapper } = await mountPages('/course-series/space')

    await vi.waitFor(() => expect(wrapper.text()).toContain('First flight'))
    expect(courseSeriesApis.getCourseSeries).toHaveBeenCalledWith('space', expect.any(AbortSignal))
  })

  it('keeps courses visible when a wider layout makes the requested page out of range', async () => {
    const courses = Array.from({ length: 9 }, (_, i) => makeCourse(String(i), 'Lesson ' + i))
    const series = await courseSeriesApis.getCourseSeries('space')
    vi.mocked(courseSeriesApis.getCourseSeries)
      .mockResolvedValue({ ...series, courses: mockSeriesProjects(courses) })
      .mockClear()
    const { wrapper } = await mountPages('/course-series/space?p=2')
    await vi.waitFor(() =>
      expect(wrapper.find('a[href="/project/alice/project-8/start?series=space"]').exists()).toBe(true)
    )
    expect(wrapper.find('a[href="/project/alice/project-0/start?series=space"]').exists()).toBe(false)
    responsive.large!.value = true
    await vi.waitFor(() =>
      expect(wrapper.find('a[href="/project/alice/project-0/start?series=space"]').exists()).toBe(true)
    )
    expect(wrapper.find('a[href="/project/alice/project-8/start?series=space"]').exists()).toBe(true)
    expect(courseSeriesApis.getCourseSeries).toHaveBeenCalledOnce()
  })

  it('paginates the complete list locally and reuses it when switching pages', async () => {
    const courses = Array.from({ length: 21 }, (_, i) => makeCourse(String(i), 'Lesson ' + i))
    const series = await courseSeriesApis.getCourseSeries('space')
    vi.mocked(courseSeriesApis.getCourseSeries)
      .mockResolvedValue({ ...series, courses: mockSeriesProjects(courses) })
      .mockClear()
    const { wrapper, router } = await mountPages('/course-series/space')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Lesson 0'))
    expect(wrapper.find('a[href="/project/alice/project-20/start?series=space"]').exists()).toBe(false)
    await router.push('/course-series/space?p=2')
    await vi.waitFor(() =>
      expect(wrapper.find('a[href="/project/alice/project-0/start?series=space"]').exists()).toBe(false)
    )
    expect(courseSeriesApis.getCourseSeries).toHaveBeenCalledOnce()
    await router.push('/course-series/space?p=3')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Lesson 20'))
    expect(courseSeriesApis.getCourseSeries).toHaveBeenCalledOnce()
  })
})
