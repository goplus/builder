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
  vi.mocked(courseSeriesApis.listAllTutorialCourseLessons).mockResolvedValue(courses)
  return courses.map(({ owner, name }) => owner + '/' + name)
}

describe('course', () => {
  setupPageTests()

  it('lists a series divided into units by unit, from the whole list of its courses', async () => {
    const series = await courseSeriesApis.getTutorialCourse('space')
    vi.mocked(courseSeriesApis.getTutorialCourse).mockResolvedValue({
      ...series,
      courses: mockSeriesProjects([makeCourse('first-flight', 'First flight'), makeCourse('landing', 'Landing')]),
      units: [
        { id: 'basics', title: 'Basics', courses: ['alice/project-first-flight'] },
        { id: 'arrival', title: 'Arrival', courses: ['alice/project-landing'] }
      ]
    })
    const { wrapper, router } = await mountPages('/tutorials/courses/space?unit=2')

    await vi.waitFor(() => expect(wrapper.text()).toContain('Arrival'))
    expect(wrapper.get('a[href="/project/alice/project-landing/start?course=space"]').text()).toContain('Landing')
    expect(wrapper.find('a[href="/project/alice/project-first-flight/start?course=space"]').exists()).toBe(false)
    expect(router.currentRoute.value.fullPath).toBe('/tutorials/courses/space?unit=2')
    expect(courseSeriesApis.getTutorialCourse).toHaveBeenCalledWith('space', expect.any(AbortSignal))
  })

  it('locates a course after series data loads, then lets the learner change units', async () => {
    const original = await courseSeriesApis.getTutorialCourse('space')
    let finish!: (series: typeof original) => void
    vi.mocked(courseSeriesApis.getTutorialCourse).mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
    const { wrapper, router } = await mountPages('/tutorials/courses/space#lesson-alice/project-landing')
    expect(router.currentRoute.value.hash).toBe('#lesson-alice/project-landing')
    finish({
      ...original,
      courses: mockSeriesProjects([makeCourse('first-flight', 'First flight'), makeCourse('landing', 'Landing')]),
      units: [
        { id: 'basics', title: 'Basics', courses: ['alice/project-first-flight'] },
        { id: 'arrival', title: 'Arrival', courses: ['alice/project-landing'] }
      ]
    })
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/tutorials/courses/space?unit=2'))
    expect(wrapper.text()).toContain('Landing')
    await router.push('/tutorials/courses/space?unit=1')
    await vi.waitFor(() => expect(wrapper.text()).toContain('First flight'))
    expect(router.currentRoute.value.query.unit).toBe('1')
  })

  it('locates an ungrouped course on its page and consumes the hash', async () => {
    const courses = Array.from({ length: 21 }, (_, i) => makeCourse(String(i), 'Lesson ' + i))
    const series = await courseSeriesApis.getTutorialCourse('space')
    vi.mocked(courseSeriesApis.getTutorialCourse).mockResolvedValue({
      ...series,
      courses: mockSeriesProjects(courses),
      units: []
    })
    const { wrapper, router } = await mountPages('/tutorials/courses/space#lesson-alice/project-20')
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/tutorials/courses/space?p=3'))
    await vi.waitFor(() => expect(wrapper.text()).toContain('Lesson 20'))
    await router.push('/tutorials/courses/space?p=1')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Lesson 0'))
    expect(router.currentRoute.value.query.p).toBe('1')
  })

  it('shows the default list when the linked course is no longer in the series', async () => {
    const { wrapper, router } = await mountPages('/tutorials/courses/space#lesson-alice/project-deleted')
    await vi.waitFor(() => expect(router.currentRoute.value.hash).toBe(''))
    await vi.waitFor(() => expect(wrapper.text()).toContain('First flight'))
    expect(router.currentRoute.value.fullPath).toBe('/tutorials/courses/space')
  })

  it('clears the previous series title and links while a reused page loads a different series', async () => {
    const original = await courseSeriesApis.getTutorialCourse('space')
    vi.mocked(courseSeriesApis.getTutorialCourse).mockResolvedValue({
      ...original,
      title: 'Series A',
      courses: mockSeriesProjects([makeCourse('a', 'Lesson A')])
    })
    const { wrapper, router } = await mountPages('/tutorials/courses/space')
    await vi.waitFor(() =>
      expect(wrapper.find('a[href="/project/alice/project-a/start?course=space"]').exists()).toBe(true)
    )
    let fail!: (error: Error) => void
    vi.mocked(courseSeriesApis.getTutorialCourse).mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          fail = reject
        })
    )
    await router.push('/tutorials/courses/B')
    await vi.waitFor(() => expect(fail).toBeTypeOf('function'))
    expect(document.title).toBe('Tutorial Course - XBuilder')
    expect(wrapper.text()).not.toContain('Series A')
    expect(wrapper.find('a[href="/project/alice/project-a/start?course=space"]').exists()).toBe(false)
    fail(new Error('B unavailable'))
    await vi.waitFor(() => expect(wrapper.text()).toContain('Failed to load course'))
    expect(wrapper.text()).not.toContain('Series A')
    expect(wrapper.find('a[href="/project/alice/project-a/start?course=space"]').exists()).toBe(false)
    vi.mocked(courseSeriesApis.getTutorialCourse).mockResolvedValue({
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
      expect(wrapper.find('a[href="/project/alice/project-b/start?course=B"]').exists()).toBe(true)
    )
    expect(document.title).toBe('Series B - Tutorial Course - XBuilder')
  })

  it('lists a series not divided a page at a time', async () => {
    const { wrapper } = await mountPages('/tutorials/courses/space')

    await vi.waitFor(() => expect(wrapper.text()).toContain('First flight'))
    expect(courseSeriesApis.getTutorialCourse).toHaveBeenCalledWith('space', expect.any(AbortSignal))
  })

  it('keeps courses visible when a wider layout makes the requested page out of range', async () => {
    const courses = Array.from({ length: 9 }, (_, i) => makeCourse(String(i), 'Lesson ' + i))
    const series = await courseSeriesApis.getTutorialCourse('space')
    vi.mocked(courseSeriesApis.getTutorialCourse)
      .mockResolvedValue({ ...series, courses: mockSeriesProjects(courses) })
      .mockClear()
    const { wrapper } = await mountPages('/tutorials/courses/space?p=2')
    await vi.waitFor(() =>
      expect(wrapper.find('a[href="/project/alice/project-8/start?course=space"]').exists()).toBe(true)
    )
    expect(wrapper.find('a[href="/project/alice/project-0/start?course=space"]').exists()).toBe(false)
    responsive.large!.value = true
    await vi.waitFor(() =>
      expect(wrapper.find('a[href="/project/alice/project-0/start?course=space"]').exists()).toBe(true)
    )
    expect(wrapper.find('a[href="/project/alice/project-8/start?course=space"]').exists()).toBe(true)
    expect(courseSeriesApis.getTutorialCourse).toHaveBeenCalledOnce()
  })

  it('paginates the complete list locally and reuses it when switching pages', async () => {
    const courses = Array.from({ length: 21 }, (_, i) => makeCourse(String(i), 'Lesson ' + i))
    const series = await courseSeriesApis.getTutorialCourse('space')
    vi.mocked(courseSeriesApis.getTutorialCourse)
      .mockResolvedValue({ ...series, courses: mockSeriesProjects(courses) })
      .mockClear()
    const { wrapper, router } = await mountPages('/tutorials/courses/space')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Lesson 0'))
    expect(wrapper.find('a[href="/project/alice/project-20/start?course=space"]').exists()).toBe(false)
    await router.push('/tutorials/courses/space?p=2')
    await vi.waitFor(() =>
      expect(wrapper.find('a[href="/project/alice/project-0/start?course=space"]').exists()).toBe(false)
    )
    expect(courseSeriesApis.getTutorialCourse).toHaveBeenCalledOnce()
    await router.push('/tutorials/courses/space?p=3')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Lesson 20'))
    expect(courseSeriesApis.getTutorialCourse).toHaveBeenCalledOnce()
  })
})
