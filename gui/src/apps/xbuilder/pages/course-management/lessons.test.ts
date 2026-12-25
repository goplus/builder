import { describe, expect, it, vi } from 'vitest'
import { mountPages, setupPageTests, signIn } from '@/apps/xbuilder/pages/test'
import { getCourse, listSignedInUserCourses } from '@/apis/course'
import { deleteProject, getProject, listSignedInUserProjects, ProjectType } from '@/apis/project'
import { makeProject } from '@/apis/project-test'
import LessonItem from '@/components/course/management/LessonItem.vue'

describe('lesson management', () => {
  setupPageTests()

  it('opens the owner’s lessons from course management even with no courses', async () => {
    await signIn({ canManageCourses: true })
    vi.mocked(listSignedInUserCourses).mockResolvedValue({ data: [], total: 0 })
    vi.mocked(listSignedInUserProjects).mockResolvedValue({ data: [], total: 0 })
    const { wrapper, router } = await mountPages('/course-management')
    await vi.waitFor(() => expect(wrapper.text()).toContain('No courses yet'))
    await wrapper.get('a[aria-label="My lessons link"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.text()).toContain('No lessons yet'))
    expect(router.currentRoute.value.path).toBe('/course-management/lessons')
    await wrapper.get('a[aria-label="Course management link"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.text()).toContain('No courses yet'))
  })

  it('blocks direct access without course management permission', async () => {
    await signIn()
    const { wrapper } = await mountPages('/course-management/lessons')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Access denied'))
    expect(listSignedInUserProjects).not.toHaveBeenCalled()
    expect(listSignedInUserCourses).not.toHaveBeenCalled()
  })

  it('does not offer deletion when the course list is incomplete', async () => {
    await signIn({ canManageCourses: true })
    const lesson = { ...makeProject('sample'), type: ProjectType.GuidedLesson }
    vi.mocked(listSignedInUserProjects).mockImplementation(async (params) =>
      params?.type === lesson.type ? { data: [lesson], total: 1 } : { data: [], total: 0 }
    )
    vi.mocked(listSignedInUserCourses).mockResolvedValue({ data: [], total: 1 })
    const { wrapper } = await mountPages('/course-management/lessons')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Failed to load lessons and courses'))
    expect(wrapper.find('[aria-label^="Delete lesson"]').exists()).toBe(false)
  })

  it('skips a replacement project with the same name on single deletion', async () => {
    await signIn({ canManageCourses: true })
    const lesson = { ...makeProject('sample'), type: ProjectType.GuidedLesson }
    vi.mocked(listSignedInUserProjects).mockImplementation(async (params) =>
      params?.type === lesson.type ? { data: [lesson], total: 1 } : { data: [], total: 0 }
    )
    vi.mocked(listSignedInUserCourses).mockResolvedValue({ data: [], total: 0 })
    vi.mocked(deleteProject).mockResolvedValue(undefined)
    vi.mocked(getProject).mockResolvedValue({ ...lesson, id: 'replacement' })
    const { wrapper } = await mountPages('/course-management/lessons')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Not in a course (1 of 1)'))
    await wrapper.get('[aria-label^="Delete lesson "]').trigger('click')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Delete lesson?'))
    const dialog = wrapper.findAll('[role="dialog"]').find((item) => item.text().includes('This cannot be undone'))
    await dialog!.get('[aria-label="Confirm button"]').trigger('click')
    await vi.waitFor(() => expect(listSignedInUserCourses).toHaveBeenCalledTimes(3))
    expect(getProject).toHaveBeenCalled()
    expect(deleteProject).not.toHaveBeenCalled()
  })

  it('filters across pages and types and rechecks membership after confirmation', async () => {
    await signIn({ canManageCourses: true })
    const course = await getCourse('space')
    const linked = { ...makeProject('project-first-flight'), type: ProjectType.GuidedLesson }
    const draft = { ...makeProject('draft'), type: ProjectType.GuidedLesson }
    const other = { ...makeProject('other'), type: ProjectType.PlaygroundLesson }
    vi.mocked(listSignedInUserProjects).mockImplementation(async (params) => {
      if (params?.type === ProjectType.PlaygroundLesson) return { data: [other], total: 1 }
      return { data: params?.pageIndex === 1 ? [linked] : [draft], total: 2 }
    })
    vi.mocked(listSignedInUserCourses).mockImplementation(async (params) => ({
      data: params?.pageIndex === 1 ? [{ ...course, id: 'empty', lessons: [] }] : [course],
      total: 2
    }))
    vi.mocked(getProject).mockImplementation(async (_, name) => (name === 'draft' ? draft : other))
    vi.mocked(deleteProject).mockResolvedValue(undefined)
    const { wrapper } = await mountPages('/course-management/lessons')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Not in a course (2 of 3)'))
    const filter = wrapper.get<HTMLInputElement>('input[type="checkbox"]')
    expect(filter.element.checked).toBe(true)
    expect(wrapper.findAllComponents(LessonItem)).toHaveLength(2)
    expect(wrapper.text()).not.toContain(course.title)
    await filter.setValue(false)
    const cards = wrapper.findAllComponents(LessonItem)
    expect(cards).toHaveLength(3)
    const linkedCard = cards.find((card) => card.props('lesson').id === linked.id)!
    expect(linkedCard.text()).toContain(course.title)
    expect(linkedCard.get('a').attributes('href')).toBe('/project/alice/project-first-flight')
    expect(linkedCard.find('button').exists()).toBe(false)
    expect(wrapper.findAll('[aria-label^="Delete lesson "]')).toHaveLength(2)
    await filter.setValue(true)
    expect(wrapper.findAllComponents(LessonItem)).toHaveLength(2)
    expect(wrapper.text()).not.toContain(course.title)
    await wrapper.get('[aria-label="Delete unassigned lessons"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.text()).toContain('All 2 unassigned lessons'))
    expect(deleteProject).not.toHaveBeenCalled()
    course.lessons.push('alice/draft')
    const dialog = wrapper.findAll('[role="dialog"]').find((item) => item.text().includes('This cannot be undone'))
    await dialog!.get('[aria-label="Confirm button"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Not in a course (1 of 3)'))
    expect(vi.mocked(deleteProject).mock.calls).toEqual([['alice', 'other']])
  })
})
