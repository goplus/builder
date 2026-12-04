import { describe, expect, it, vi } from 'vitest'
import { makeProject, mountPages, setupPageTests, signIn } from '../test'
import * as copilotApis from '@/apis/copilot'
import * as projectApis from '@/apis/project'
import { ProjectType } from '@/apis/project'

describe('standalone course start', () => {
  setupPageTests()

  it('starts Guided at the released entrypoint and supplies the released prompt to Copilot', async () => {
    await signIn()
    const project = makeProject('lesson')
    const files = (entrypoint: string, prompt: string) => ({
      'index.json': 'data:application/json,' + encodeURIComponent(JSON.stringify({ entrypoint })),
      'prompt.md': 'data:text/plain,' + encodeURIComponent(prompt)
    })
    vi.mocked(projectApis.getProject).mockImplementation(async (owner, name) => {
      if (name !== project.name) return { ...makeProject(name), owner }
      return {
        ...project,
        type: ProjectType.GuidedCourse,
        files: files('/explore', 'Draft prompt'),
        latestRelease: {
          id: 'r1',
          createdAt: project.createdAt,
          updatedAt: project.updatedAt,
          projectFullName: 'alice/lesson',
          name: '1.0.0',
          description: '',
          remixCount: 0,
          thumbnail: '',
          files: files('/editor/alice/sample', 'Introduce the learner to the stage.')
        }
      }
    })
    vi.mocked(copilotApis.generateCopilotMessage).mockImplementation(async function* () {
      yield { type: 'text_delta', data: { text: 'Welcome to the stage.' } }
      yield { type: 'done', data: { finishReason: 'stop' } }
    })

    const { router, wrapper } = await mountPages('/project/alice/lesson/start')
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/editor/alice/sample/sprites'))
    await vi.waitFor(() => expect(wrapper.text()).toContain('Welcome to the stage.'), { timeout: 4000 })
    expect(copilotApis.generateCopilotMessage).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          content: expect.objectContaining({ text: expect.stringContaining('Introduce the learner to the stage.') })
        })
      ]),
      expect.anything()
    )
  })

  it('uses the canonical project address to start a Playground', async () => {
    await signIn()
    vi.mocked(projectApis.getProject).mockResolvedValue({
      ...makeProject('lesson'),
      type: ProjectType.PlaygroundCourse
    })
    const { router } = await mountPages('/project/ALICE/LESSON/start')
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/project/alice/lesson/playground'))
  })
})
