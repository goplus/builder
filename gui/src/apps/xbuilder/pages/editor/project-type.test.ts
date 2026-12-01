import { describe, expect, it, vi } from 'vitest'
import { makeProject, mountPages, setupPageTests, signIn } from '../test'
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
})
