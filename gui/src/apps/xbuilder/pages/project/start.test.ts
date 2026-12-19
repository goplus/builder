import { describe, expect, it, vi } from 'vitest'
// Register page-test mocks before loading modules that use them.
import { makeProject, mountPages, setupPageTests, signIn } from '../test'
import * as copilotApis from '@/apis/copilot'
import * as projectApis from '@/apis/project'
import { ProjectType } from '@/apis/project'

describe('course start', () => {
  setupPageTests()

  it('starts Guided at the released entrypoint and supplies the released prompt to Copilot', async () => {
    await signIn()
    const project = makeProject('project-first-flight')
    const files = (entrypoint: string, prompt: string) => ({
      'index.json': 'data:application/json,' + encodeURIComponent(JSON.stringify({ entrypoint })),
      'prompt.md': 'data:text/plain,' + encodeURIComponent(prompt)
    })
    vi.mocked(projectApis.getProject).mockImplementation(async (owner, name) => {
      if (name !== project.name) return { ...makeProject(name), owner }
      return {
        ...project,
        type: ProjectType.GuidedLesson,
        files: files('/explore', 'Draft prompt'),
        latestRelease: {
          id: 'r1',
          createdAt: project.createdAt,
          updatedAt: project.updatedAt,
          projectFullName: 'alice/project-first-flight',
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

    const { router, wrapper } = await mountPages('/project/alice/project-first-flight/start?series=space')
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

  it('starts Guided Copilot on the current page when the course has no entrypoint', async () => {
    await signIn()
    const project = { ...makeProject('project-first-flight'), type: ProjectType.GuidedLesson }
    vi.mocked(projectApis.getProject).mockResolvedValue({
      ...project,
      files: {
        'index.json': 'data:application/json,' + encodeURIComponent(JSON.stringify({ entrypoint: '' })),
        'prompt.md': 'data:text/plain,Welcome'
      }
    })
    vi.mocked(copilotApis.generateCopilotMessage).mockImplementation(async function* () {
      yield { type: 'done', data: { finishReason: 'stop' } }
    })
    const start = '/project/alice/project-first-flight/start?series=space'
    const { router } = await mountPages(start)
    await vi.waitFor(() => expect(copilotApis.generateCopilotMessage).toHaveBeenCalled())
    expect(router.currentRoute.value.fullPath).toBe(start)
  })

  it('stores the current Guided project address and series when starting from an old link', async () => {
    await signIn()
    const course = {
      ...makeProject('project-first-flight'),
      id: 'first-flight',
      type: ProjectType.GuidedLesson,
      files: {
        'index.json': 'data:application/json,' + encodeURIComponent(JSON.stringify({ entrypoint: '/explore' })),
        'prompt.md': 'data:text/plain,Try%20Builder'
      }
    }
    vi.mocked(projectApis.getProject).mockResolvedValue(course)
    vi.mocked(copilotApis.generateCopilotMessage).mockImplementation(async function* () {
      yield { type: 'done', data: { finishReason: 'stop' } }
    })
    const { router } = await mountPages('/project/alice/old-name/start?series=space')
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/explore'))
    const stored = JSON.parse(sessionStorage.getItem('builder-guided-course-project')!)
    expect(stored.__value__).toEqual({ owner: 'alice', name: course.name, seriesID: 'space' })
  })

  it.each(['other', 'PROJECT-FIRST-FLIGHT'])('rejects a resolved project outside the series: %s', async (name) => {
    await signIn()
    const path = `/project/alice/${name}/start?series=space`
    const { router, wrapper } = await mountPages(path)
    await vi.waitFor(() => expect(wrapper.text()).toContain('This course does not belong to the selected series.'))
    expect(router.currentRoute.value.fullPath).toBe(path)
    expect(copilotApis.generateCopilotMessage).not.toHaveBeenCalled()
  })

  it('requires a series before loading the project', async () => {
    await signIn()
    const path = '/project/alice/project-first-flight/start'
    const { router, wrapper } = await mountPages(path)
    await vi.waitFor(() => expect(wrapper.text()).toContain('open this course from its course series'))
    expect(router.currentRoute.value.fullPath).toBe(path)
    expect(projectApis.getProject).not.toHaveBeenCalled()
  })
})
