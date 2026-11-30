import { describe, expect, it, vi } from 'vitest'
import { makeProject, mountPages, setupPageTests, signIn } from '../test'
import { getCourseSeries } from '@/apis/course-series'
import { getProject, ProjectType } from '@/apis/project'
import { getSignedInUser } from '@/apis/user'
import EditorContextProvider from '@/components/editor/EditorContextProvider.vue'

describe('editor project selection', () => {
  setupPageTests()

  it.each([
    ['alice', 'working game'],
    ['bob', 'released game']
  ])('opens the correct game files for canonical owner %s before a profile read completes', async (owner, code) => {
    await signIn()
    vi.mocked(getSignedInUser).mockImplementation(() => new Promise(() => {}))
    const sample = makeProject('sample')
    vi.mocked(getProject).mockResolvedValue({
      ...sample,
      owner,
      files: { 'main.spx': 'data:text/plain,working%20game' },
      latestRelease: {
        id: 'first-release',
        name: 'v1.0.0',
        createdAt: sample.createdAt,
        updatedAt: sample.updatedAt,
        projectFullName: owner + '/sample',
        description: '',
        remixCount: 0,
        files: { 'main.spx': 'data:text/plain,released%20game' },
        thumbnail: ''
      }
    })
    const { wrapper } = await mountPages('/editor/' + owner.toUpperCase() + '/SAMPLE')
    await vi.waitFor(() => expect(wrapper.getComponent(EditorContextProvider).props('project').stage.code).toBe(code), {
      timeout: 6000
    })
  })

  it('restricts course editing to its owner even for course managers', async () => {
    await signIn({ canManageCourses: true })
    vi.mocked(getProject).mockResolvedValue({ ...makeProject('lesson'), owner: 'bob', type: ProjectType.GuidedCourse })
    const { wrapper } = await mountPages('/editor/bob/lesson')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Only the project owner can edit this course'))
  })

  it('switches between members in the editor with the same series context', async () => {
    await signIn()
    vi.mocked(getProject).mockImplementation(async (_owner, name) => ({
      ...makeProject(name),
      id: name.replace('project-', ''),
      type: ProjectType.GuidedCourse,
      files: {
        'index.json': 'data:application/json,%7B%22entrypoint%22%3A%22%2F%22%7D',
        'prompt.md': 'data:text/plain,prompt'
      }
    }))
    const { wrapper, router } = await mountPages('/editor/alice/project-first-flight?series=space')
    const trigger = '[aria-label="Course list button"]'
    await vi.waitFor(() => expect(wrapper.find(trigger).exists()).toBe(true))
    await wrapper.get(trigger).trigger('click')
    const landing = () =>
      [...document.querySelectorAll<HTMLElement>('li[role="button"]')].find((row) =>
        row.textContent?.includes('Landing')
      )
    await vi.waitFor(() => expect(landing()).toBeDefined())
    landing()!.click()
    await vi.waitFor(() =>
      expect(router.currentRoute.value.fullPath).toBe('/editor/alice/project-landing?series=space')
    )
  })

  it('rejects an editor URL that names a series the project does not belong to', async () => {
    await signIn()
    vi.mocked(getProject).mockResolvedValue({
      ...makeProject('lesson'),
      type: ProjectType.GuidedCourse,
      files: {
        'index.json': 'data:application/json,%7B%22entrypoint%22%3A%22%2F%22%7D',
        'prompt.md': 'data:text/plain,prompt'
      }
    })
    const { wrapper } = await mountPages('/editor/alice/lesson?series=other-series')
    await vi.waitFor(() => expect(wrapper.text()).toContain('This course does not belong to the selected series.'))
    expect(getCourseSeries).toHaveBeenCalledWith('other-series', expect.any(AbortSignal))
  })
})
