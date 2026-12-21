import { ref } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setupPageTests, mountPages, makeProject } from '@/apps/xbuilder/pages/test'
import { ProjectType } from '@/apis/project'
import * as courseApis from '@/apis/course'

const responsive = vi.hoisted(() => ({ large: null as ReturnType<typeof ref<boolean>> | null }))
vi.mock('@/components/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/ui')>()),
  useResponsive: () => responsive.large
}))
beforeEach(() => {
  responsive.large = ref(false)
})

function makeLesson(id: string, displayName: string) {
  return { ...makeProject('project-' + id), id, displayName, type: ProjectType.GuidedLesson }
}

function mockLessonProjects(lessons: ReturnType<typeof makeLesson>[]) {
  vi.mocked(courseApis.listAllCourseLessons).mockResolvedValue(lessons)
  return lessons.map(({ owner, name }) => owner + '/' + name)
}

describe('course', () => {
  setupPageTests()

  it('lists a course divided into units by unit, from the whole list of its lessons', async () => {
    const course = await courseApis.getCourse('space')
    vi.mocked(courseApis.getCourse).mockResolvedValue({
      ...course,
      lessons: mockLessonProjects([makeLesson('first-flight', 'First flight'), makeLesson('landing', 'Landing')]),
      units: [
        { id: 'basics', title: 'Basics', lessons: ['alice/project-first-flight'] },
        { id: 'arrival', title: 'Arrival', lessons: ['alice/project-landing'] }
      ]
    })
    const { wrapper, router } = await mountPages('/tutorials/courses/space?unit=2')

    await vi.waitFor(() => expect(wrapper.text()).toContain('Arrival'))
    expect(wrapper.get('a[href="/project/alice/project-landing/start?course=space"]').text()).toContain('Landing')
    expect(wrapper.find('a[href="/project/alice/project-first-flight/start?course=space"]').exists()).toBe(false)
    expect(router.currentRoute.value.fullPath).toBe('/tutorials/courses/space?unit=2')
    expect(courseApis.getCourse).toHaveBeenCalledWith('space', expect.any(AbortSignal))
  })

  it('locates a lesson after course data loads, then lets the learner change units', async () => {
    const original = await courseApis.getCourse('space')
    let finish!: (course: typeof original) => void
    vi.mocked(courseApis.getCourse).mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
    const { wrapper, router } = await mountPages('/tutorials/courses/space#lesson-alice/project-landing')
    expect(router.currentRoute.value.hash).toBe('#lesson-alice/project-landing')
    finish({
      ...original,
      lessons: mockLessonProjects([makeLesson('first-flight', 'First flight'), makeLesson('landing', 'Landing')]),
      units: [
        { id: 'basics', title: 'Basics', lessons: ['alice/project-first-flight'] },
        { id: 'arrival', title: 'Arrival', lessons: ['alice/project-landing'] }
      ]
    })
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/tutorials/courses/space?unit=2'))
    expect(wrapper.text()).toContain('Landing')
    await router.push('/tutorials/courses/space?unit=1')
    await vi.waitFor(() => expect(wrapper.text()).toContain('First flight'))
    expect(router.currentRoute.value.query.unit).toBe('1')
  })

  it('locates an ungrouped lesson on its page and consumes the hash', async () => {
    const lessons = Array.from({ length: 21 }, (_, i) => makeLesson(String(i), 'Lesson ' + i))
    const course = await courseApis.getCourse('space')
    vi.mocked(courseApis.getCourse).mockResolvedValue({
      ...course,
      lessons: mockLessonProjects(lessons),
      units: []
    })
    const { wrapper, router } = await mountPages('/tutorials/courses/space#lesson-alice/project-20')
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe('/tutorials/courses/space?p=3'))
    await vi.waitFor(() => expect(wrapper.text()).toContain('Lesson 20'))
    await router.push('/tutorials/courses/space?p=1')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Lesson 0'))
    expect(router.currentRoute.value.query.p).toBe('1')
  })

  it('shows the default list when the linked lesson is no longer in the course', async () => {
    const { wrapper, router } = await mountPages('/tutorials/courses/space#lesson-alice/project-deleted')
    await vi.waitFor(() => expect(router.currentRoute.value.hash).toBe(''))
    await vi.waitFor(() => expect(wrapper.text()).toContain('First flight'))
    expect(router.currentRoute.value.fullPath).toBe('/tutorials/courses/space')
  })

  it('clears the previous course title and links while a reused page loads a different course', async () => {
    const original = await courseApis.getCourse('space')
    vi.mocked(courseApis.getCourse).mockResolvedValue({
      ...original,
      title: 'Course A',
      lessons: mockLessonProjects([makeLesson('a', 'Lesson A')])
    })
    const { wrapper, router } = await mountPages('/tutorials/courses/space')
    await vi.waitFor(() =>
      expect(wrapper.find('a[href="/project/alice/project-a/start?course=space"]').exists()).toBe(true)
    )
    let fail!: (error: Error) => void
    vi.mocked(courseApis.getCourse).mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          fail = reject
        })
    )
    await router.push('/tutorials/courses/B')
    await vi.waitFor(() => expect(fail).toBeTypeOf('function'))
    expect(document.title).toBe('Tutorial Course - XBuilder')
    expect(wrapper.text()).not.toContain('Course A')
    expect(wrapper.find('a[href="/project/alice/project-a/start?course=space"]').exists()).toBe(false)
    fail(new Error('B unavailable'))
    await vi.waitFor(() => expect(wrapper.text()).toContain('Failed to load course'))
    expect(wrapper.text()).not.toContain('Course A')
    expect(wrapper.find('a[href="/project/alice/project-a/start?course=space"]').exists()).toBe(false)
    vi.mocked(courseApis.getCourse).mockResolvedValue({
      ...original,
      id: 'B',
      title: 'Course B',
      lessons: mockLessonProjects([makeLesson('b', 'Lesson B')])
    })
    await wrapper
      .findAll('button')
      .find((button) => button.text() === 'Retry')!
      .trigger('click')
    await vi.waitFor(() =>
      expect(wrapper.find('a[href="/project/alice/project-b/start?course=B"]').exists()).toBe(true)
    )
    expect(document.title).toBe('Course B - Tutorial Course - XBuilder')
  })

  it('lists a course not divided a page at a time', async () => {
    const { wrapper } = await mountPages('/tutorials/courses/space')

    await vi.waitFor(() => expect(wrapper.text()).toContain('First flight'))
    expect(courseApis.getCourse).toHaveBeenCalledWith('space', expect.any(AbortSignal))
  })

  it('keeps lessons visible when a wider layout makes the requested page out of range', async () => {
    const lessons = Array.from({ length: 9 }, (_, i) => makeLesson(String(i), 'Lesson ' + i))
    const course = await courseApis.getCourse('space')
    vi.mocked(courseApis.getCourse)
      .mockResolvedValue({ ...course, lessons: mockLessonProjects(lessons) })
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
    expect(courseApis.getCourse).toHaveBeenCalledOnce()
  })

  it('paginates the complete list locally and reuses it when switching pages', async () => {
    const lessons = Array.from({ length: 21 }, (_, i) => makeLesson(String(i), 'Lesson ' + i))
    const course = await courseApis.getCourse('space')
    vi.mocked(courseApis.getCourse)
      .mockResolvedValue({ ...course, lessons: mockLessonProjects(lessons) })
      .mockClear()
    const { wrapper, router } = await mountPages('/tutorials/courses/space')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Lesson 0'))
    expect(wrapper.find('a[href="/project/alice/project-20/start?course=space"]').exists()).toBe(false)
    await router.push('/tutorials/courses/space?p=2')
    await vi.waitFor(() =>
      expect(wrapper.find('a[href="/project/alice/project-0/start?course=space"]').exists()).toBe(false)
    )
    expect(courseApis.getCourse).toHaveBeenCalledOnce()
    await router.push('/tutorials/courses/space?p=3')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Lesson 20'))
    expect(courseApis.getCourse).toHaveBeenCalledOnce()
  })
})
