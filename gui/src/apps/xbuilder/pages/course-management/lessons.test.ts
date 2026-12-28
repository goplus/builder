import type { VueWrapper } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { mountPages, setupPageTests, signIn } from '@/apps/xbuilder/pages/test'
import { getCourse, listSignedInUserCourses } from '@/apis/course'
import { deleteProject, listSignedInUserProjects, ProjectType } from '@/apis/project'
import { makeProject } from '@/apis/project-test'
import { getSignedInUser } from '@/apis/user'
import { mockCompleteSignIn } from '@/stores/user/test'
import LessonItem from '@/components/course/management/LessonItem.vue'

async function confirmDeletion(wrapper: VueWrapper) {
  const dialog = wrapper.findAll('[role="dialog"]').find((item) => item.text().includes('This cannot be undone'))
  await dialog!.get('[aria-label="Confirm button"]').trigger('click')
}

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
    let lesson = { ...makeProject('sample'), type: ProjectType.GuidedLesson }
    vi.mocked(listSignedInUserProjects).mockImplementation(async (params) =>
      params?.type === lesson.type ? { data: [lesson], total: 1 } : { data: [], total: 0 }
    )
    vi.mocked(listSignedInUserCourses).mockResolvedValue({ data: [], total: 0 })
    vi.mocked(deleteProject).mockResolvedValue(undefined)
    const { wrapper } = await mountPages('/course-management/lessons')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Not in a course (1 of 1)'))
    await wrapper.get('[aria-label^="Delete lesson "]').trigger('click')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Delete lesson?'))
    lesson = { ...lesson, id: 'replacement' }
    await confirmDeletion(wrapper)
    await vi.waitFor(() => expect(document.body.textContent).toContain('Deleted 0 of 1'))
    expect(deleteProject).not.toHaveBeenCalled()
  })

  it('discards a pending deletion when another manager signs in', async () => {
    await signIn({ canManageCourses: true })
    const alice = await getSignedInUser()
    const lesson = { ...makeProject('sample'), type: ProjectType.GuidedLesson }
    vi.mocked(listSignedInUserProjects).mockImplementation(async (params) =>
      params?.type === lesson.type ? { data: [lesson], total: 1 } : { data: [], total: 0 }
    )
    vi.mocked(listSignedInUserCourses).mockResolvedValue({ data: [], total: 0 })
    vi.mocked(deleteProject).mockResolvedValue(undefined)
    const { wrapper, signedIn } = await mountPages('/course-management/lessons')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Not in a course (1 of 1)'))
    await wrapper.get('[aria-label^="Delete lesson "]').trigger('click')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Delete lesson?'))

    vi.mocked(getSignedInUser).mockResolvedValue({ ...alice, username: 'bob' })
    vi.mocked(listSignedInUserProjects).mockResolvedValue({ data: [], total: 0 })
    await mockCompleteSignIn(signedIn, 'bob-token')
    await vi.waitFor(() => expect(wrapper.text()).toContain('No lessons yet'))
    vi.mocked(listSignedInUserCourses).mockClear()
    await confirmDeletion(wrapper)
    await vi.waitFor(() => expect(wrapper.text()).not.toContain('Delete lesson?'))
    expect(listSignedInUserCourses).not.toHaveBeenCalled()
    expect(deleteProject).not.toHaveBeenCalled()
    expect(document.body.textContent).not.toContain('Deleted 0 of 1')
  })

  it('rechecks once across concurrent deletes and counts only successful deletions', async () => {
    await signIn({ canManageCourses: true })
    const targets = Array.from({ length: 11 }, (_, i) => ({
      ...makeProject(String(i)),
      type: ProjectType.GuidedLesson
    }))
    let current = targets
    vi.mocked(listSignedInUserProjects).mockImplementation(async (params) =>
      params?.type === ProjectType.GuidedLesson ? { data: current, total: current.length } : { data: [], total: 0 }
    )
    vi.mocked(listSignedInUserCourses).mockResolvedValue({ data: [], total: 0 })
    vi.mocked(deleteProject).mockResolvedValue(undefined).mockRejectedValueOnce(new Error('Delete failed'))

    const { wrapper } = await mountPages('/course-management/lessons')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Not in a course (11 of 11)'))
    await wrapper.get('[aria-label="Delete unassigned lessons"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.text()).toContain('All 11 unassigned lessons'))
    current = [...targets.slice(0, 10), { ...targets[10], revision: 2 }]
    await confirmDeletion(wrapper)
    await vi.waitFor(() => expect(document.body.textContent).toContain('Deleted 9 of 11'))
    expect(deleteProject).toHaveBeenCalledTimes(10)
    expect(deleteProject).not.toHaveBeenCalledWith('alice', '10')
    // Initial load, one recheck, and a final refresh.
    expect(listSignedInUserCourses).toHaveBeenCalledTimes(3)
    expect(listSignedInUserProjects).toHaveBeenCalledTimes(6)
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
    vi.mocked(deleteProject).mockResolvedValue(undefined)
    const { wrapper } = await mountPages('/course-management/lessons')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Not in a course (2 of 3)'))
    const filter = wrapper.get<HTMLInputElement>('input[type="checkbox"]')
    expect(filter.element.checked).toBe(true)
    expect(wrapper.findAllComponents(LessonItem)).toHaveLength(2)
    expect(wrapper.text()).not.toContain(course.title)
    expect(wrapper.find('a[href="/editor/alice/draft"]').exists()).toBe(true)
    expect(wrapper.find('a[href="/editor/alice/other"]').exists()).toBe(true)
    await filter.setValue(false)
    const cards = wrapper.findAllComponents(LessonItem)
    expect(cards).toHaveLength(3)
    const linkedCard = cards.find((card) => card.props('lesson').id === linked.id)!
    expect(linkedCard.text()).toContain(course.title)
    expect(linkedCard.get('a').attributes('href')).toBe('/editor/alice/project-first-flight?course=space')
    expect(linkedCard.find('button').exists()).toBe(false)
    expect(wrapper.findAll('[aria-label^="Delete lesson "]')).toHaveLength(2)
    await filter.setValue(true)
    expect(wrapper.findAllComponents(LessonItem)).toHaveLength(2)
    expect(wrapper.text()).not.toContain(course.title)
    await wrapper.get('[aria-label="Delete unassigned lessons"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.text()).toContain('All 2 unassigned lessons'))
    expect(deleteProject).not.toHaveBeenCalled()
    course.lessons.push('alice/draft')
    await confirmDeletion(wrapper)
    await vi.waitFor(() => expect(wrapper.text()).toContain('Not in a course (1 of 3)'))
    expect(vi.mocked(deleteProject).mock.calls).toEqual([['alice', 'other']])
  })
})
