import { nextTick, ref } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import { makeProject, mountPages, setupPageTests, signIn } from '../test'
import * as copilotApis from '@/apis/copilot'
import { getCourseSeries, listAllCourseSeriesCourses } from '@/apis/course-series'
import * as projectApis from '@/apis/project'
import { localHelpers } from '@/models/common/local'
import { GuidedCourseProject } from '@/models/guided-course/project'
import { openCourseProjectPreview } from '@/components/course-editor/preview'
import EditorContextProvider from '@/components/editor/EditorContextProvider.vue'

describe('standalone Guided preview', () => {
  setupPageTests()

  async function openPreview(entrypoint: string, seriesID: string | null = null) {
    await signIn()
    const tab = { sessionStorage, location: { replace: vi.fn() }, opener: window }
    vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window)
    vi.mocked(copilotApis.generateCopilotMessage).mockImplementation(async function* () {
      yield { type: 'text_delta', data: { text: 'Welcome to the preview.' } }
      yield { type: 'done', data: { finishReason: 'stop' } }
    })
    const author = new GuidedCourseProject()
    author.setMetadata({ id: 'course-id', owner: 'alice', name: 'course', displayName: 'Guided lesson' })
    author.setPrompt('Unsaved instructions for draft B')
    author.setEntrypoint(entrypoint)
    await openCourseProjectPreview(author, { currentPath: ref([]), push: vi.fn() }, seriesID)
    expect(tab.opener).toBeNull()
    author.setPrompt('New author edit after opening the preview')
    author.dispose()
    return mountPages(tab.location.replace.mock.calls[0][0], { showTutorialsEntry: false })
  }

  it('rejects a missing entrypoint before opening a preview tab', async () => {
    await expect(openPreview('')).rejects.toThrow()
    expect(window.open).not.toHaveBeenCalled()
    expect(copilotApis.generateCopilotMessage).not.toHaveBeenCalled()
  })

  it('guides the in-memory snapshot without fetching the saved project or a series', async () => {
    const { router, wrapper } = await openPreview('/')
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/'))
    await vi.waitFor(() => expect(wrapper.text()).toContain('Welcome to the preview.'), { timeout: 4000 })
    expect(copilotApis.generateCopilotMessage).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          content: expect.objectContaining({ text: expect.stringContaining('Unsaved instructions for draft B') })
        })
      ]),
      expect.anything()
    )
    expect(projectApis.getProject).not.toHaveBeenCalled()
    expect(getCourseSeries).not.toHaveBeenCalled()
    await wrapper.get('[aria-label="End preview button"]').trigger('click')
    expect(wrapper.find('[aria-label="End preview button"]').exists()).toBe(false)
    expect(wrapper.find('[aria-label="Navbar tutorials link"]').exists()).toBe(false)
  })

  it('validates series membership before starting the Guided preview session', async () => {
    const { wrapper } = await openPreview('/', 'other-series')
    await vi.waitFor(() => expect(wrapper.text()).toContain('This course does not belong to the selected series.'))
    expect(getCourseSeries).toHaveBeenCalledWith('other-series', expect.any(AbortSignal))
    expect(projectApis.getProject).not.toHaveBeenCalled()
    expect(copilotApis.generateCopilotMessage).not.toHaveBeenCalled()
  })

  it('resets the practice copy when restarting or switching a series preview on the same sample page', async () => {
    const entrypoint = '/editor/alice/sample/stage/code'
    const series = await getCourseSeries('space')
    const first = { ...makeProject('course'), id: 'course-id', type: projectApis.ProjectType.GuidedCourse }
    const second = { ...makeProject('landing'), displayName: 'Landing', type: projectApis.ProjectType.GuidedCourse }
    vi.mocked(listAllCourseSeriesCourses).mockResolvedValue([first, second])
    vi.mocked(getCourseSeries).mockResolvedValue({
      ...series,
      courses: ['alice/course', 'alice/landing']
    })
    const sample = { ...makeProject('sample'), files: { 'main.spx': 'data:text/plain,Original' } }
    vi.mocked(projectApis.getProject).mockImplementation(async (_owner, name) =>
      name === sample.name
        ? sample
        : {
            ...makeProject(second.name),
            ...second,
            files: {
              'index.json': 'data:application/json,' + encodeURIComponent(JSON.stringify({ entrypoint })),
              'prompt.md': 'data:text/plain,Instructions%20for%20the%20next%20lesson'
            }
          }
    )
    const { router, wrapper } = await openPreview(entrypoint, series.id)
    const practice = () => wrapper.getComponent(EditorContextProvider).props('project')
    await vi.waitFor(() => expect(practice().stage.code).toBe('Original'), { timeout: 5000 })

    for (const [selector, label] of [
      ['li button', 'Restart course'],
      ['li', second.displayName]
    ]) {
      const previous = practice()
      previous.stage.setCode('My practice edits')
      await wrapper.get('[aria-label="Tutorial course entry"]').trigger('click')
      const menuItem = () =>
        [...document.querySelectorAll<HTMLElement>(selector)].find((item) => item.textContent?.includes(label))
      await vi.waitFor(() => expect(menuItem()).toBeDefined())
      menuItem()!.click()
      await vi.waitFor(() => expect(practice().stage.code).toBe('Original'))
      expect(practice()).not.toBe(previous)
      expect(router.currentRoute.value.fullPath).toBe(entrypoint)
    }
    expect(projectApis.getProject).toHaveBeenCalledWith(second.owner, second.name, undefined)
    expect(localHelpers.load).not.toHaveBeenCalled()
    expect(projectApis.updateProject).not.toHaveBeenCalled()
  })

  it('opens a practice copy of the sample release even when the author owns it', async () => {
    const sample = makeProject('sample')
    sample.files = { 'main.spx': 'data:text/plain,Working' }
    sample.latestRelease = {
      id: 'release',
      name: 'v1.0.0',
      createdAt: sample.createdAt,
      updatedAt: sample.updatedAt,
      projectFullName: 'alice/sample',
      description: '',
      thumbnail: '',
      remixCount: 0,
      files: { 'main.spx': 'data:text/plain,Released' }
    }
    vi.mocked(projectApis.getProject).mockResolvedValue(sample)
    const { wrapper } = await openPreview('/editor/alice/sample?publish')
    await vi.waitFor(() => expect(wrapper.findComponent(EditorContextProvider).exists()).toBe(true), { timeout: 5000 })
    const { project, state } = wrapper.getComponent(EditorContextProvider).props()
    expect(project.stage.code).toBe('Released')
    project.stage.setCode('Learner changes')
    await nextTick()
    expect(state.editing.dirty).toBe(true)
    expect(state.editing.saving).toBeNull()
    expect(localHelpers.load).not.toHaveBeenCalled()
    expect(projectApis.updateProject).not.toHaveBeenCalled()
    expect(wrapper.text()).not.toContain('Publish project...')
    await wrapper.get('[aria-label="End preview button"]').trigger('click')
    expect(state.editing.saving).toBeNull()
  })
})
