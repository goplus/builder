import { describe, expect, it, vi } from 'vitest'
// Register page-test mocks before loading modules that use them.
import { makeProject, mountPages, setupPageTests, signIn } from '../test'
import * as copilotApis from '@/apis/copilot'
import * as projectApis from '@/apis/project'
import { ProjectType } from '@/apis/project'

describe('lesson start', () => {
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

    const { router, wrapper } = await mountPages('/project/alice/project-first-flight/start?course=space')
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

  it('starts Guided Copilot on the current page when the lesson has no entrypoint', async () => {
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
    const start = '/project/alice/project-first-flight/start?course=space'
    const { router } = await mountPages(start)
    await vi.waitFor(() => expect(copilotApis.generateCopilotMessage).toHaveBeenCalled())
    expect(router.currentRoute.value.fullPath).toBe(start)
  })

  it('stores the current Guided project address and course when starting from an old link', async () => {
    await signIn()
    const lesson = {
      ...makeProject('project-first-flight'),
      id: 'first-flight',
      type: ProjectType.GuidedLesson,
      files: {
        'index.json': 'data:application/json,' + encodeURIComponent(JSON.stringify({ entrypoint: '/explore' })),
        'prompt.md': 'data:text/plain,Try%20Builder'
      }
    }
    vi.mocked(projectApis.getProject).mockResolvedValue(lesson)
    vi.mocked(copilotApis.generateCopilotMessage).mockImplementation(async function* () {
      yield { type: 'done', data: { finishReason: 'stop' } }
    })
    const { router } = await mountPages('/project/alice/old-name/start?course=space')
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/explore'))
    const stored = JSON.parse(sessionStorage.getItem('builder-guided-lesson-project')!)
    expect(stored.__value__).toEqual({ owner: 'alice', name: lesson.name, courseID: 'space' })
  })

  it.each(['other', 'PROJECT-FIRST-FLIGHT'])('rejects a resolved project outside the course: %s', async (name) => {
    await signIn()
    const path = `/project/alice/${name}/start?course=space`
    const { router, wrapper } = await mountPages(path)
    await vi.waitFor(() => expect(wrapper.text()).toContain('This lesson does not belong to the selected course.'))
    expect(router.currentRoute.value.fullPath).toBe(path)
    expect(copilotApis.generateCopilotMessage).not.toHaveBeenCalled()
  })

  it('requires a course before loading the project', async () => {
    await signIn()
    const path = '/project/alice/project-first-flight/start'
    const { router, wrapper } = await mountPages(path)
    await vi.waitFor(() => expect(wrapper.text()).toContain('open this lesson from its course'))
    expect(router.currentRoute.value.fullPath).toBe(path)
    expect(projectApis.getProject).not.toHaveBeenCalled()
  })
})
