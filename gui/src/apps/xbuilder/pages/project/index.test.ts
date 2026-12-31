import { afterEach, assert, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { setupPageTests, mountPages, signIn, makeProject } from '@/apps/xbuilder/pages/test'
import * as projectApis from '@/apis/project'
import * as releaseApis from '@/apis/project-release'
import * as userApis from '@/apis/user'
import { GameProject } from '@/models/game/project'
import { UIError } from '@/components/ui'
import ProjectRunner from '@/components/project/game/runner/ProjectRunner.vue'
import ProjectRunnerSurface from '@/components/project/game/runner/ProjectRunnerSurface.vue'

describe('community project', () => {
  setupPageTests()

  it('keeps the same empty loading area until the project and details component are ready', async () => {
    let finishProject!: (project: projectApis.ProjectRecordData) => void
    vi.mocked(projectApis.getProject).mockImplementationOnce(() => new Promise((resolve) => (finishProject = resolve)))
    let finishComponent!: () => void
    const componentReady = new Promise<void>((resolve) => (finishComponent = resolve))
    const loadingComponent = vi.fn(() => componentReady)
    vi.doMock('@/components/project/guided-lesson/GuidedLessonProjectDetails.vue', async (importOriginal) => {
      await loadingComponent()
      return importOriginal<typeof import('@/components/project/guided-lesson/GuidedLessonProjectDetails.vue')>()
    })

    try {
      const { wrapper } = await mountPages('/project/alice/lesson')
      const loading = '[aria-label="Loading project details"]'
      const loadingArea = wrapper.get(loading).element
      expect(wrapper.find('nav').exists()).toBe(true)
      expect(loadingArea.childElementCount).toBe(0)

      finishProject({ ...makeProject('lesson'), type: projectApis.ProjectType.GuidedLesson })
      await vi.waitFor(() => expect(loadingComponent).toHaveBeenCalled())
      expect(wrapper.get(loading).element).toBe(loadingArea)

      finishComponent()
      await vi.waitFor(() => expect(wrapper.get('h1').text()).toBe('lesson'))
      expect(wrapper.find(loading).exists()).toBe(false)
    } finally {
      finishComponent()
      vi.doUnmock('@/components/project/guided-lesson/GuidedLessonProjectDetails.vue')
    }
  })

  it('shows a project load error in the same area above the footer', async () => {
    let failProject!: (error: Error) => void
    vi.mocked(projectApis.getProject).mockImplementationOnce(() => new Promise((_, reject) => (failProject = reject)))

    const { wrapper } = await mountPages('/project/alice/lesson')
    const loadingArea = wrapper.get('[aria-label="Loading project details"]').element
    failProject(new Error('Project unavailable'))

    await vi.waitFor(() => expect(loadingArea.getAttribute('role')).toBe('alert'))
    expect(loadingArea.textContent).toContain('Failed to load project')
    expect(loadingArea.nextElementSibling).toBe(wrapper.get('footer').element)
  })

  it('retries loading the Game model without requesting the project again', async () => {
    const load = vi.spyOn(GameProject.prototype, 'load').mockRejectedValueOnce(new Error('Game unavailable'))
    const { wrapper } = await mountPages('/project/alice/lesson')
    await vi.waitFor(() => expect(wrapper.getComponent(UIError).text()).toContain('Failed to load project'))

    await wrapper.getComponent(UIError).get('button').trigger('click')
    await vi.waitFor(() => expect(wrapper.get('h2').text()).toBe('lesson'))
    expect(load).toHaveBeenCalledTimes(2)
    expect(projectApis.getProject).toHaveBeenCalledOnce()
  })

  describe('fullscreen preview', () => {
    afterEach(() => {
      Reflect.deleteProperty(document, 'fullscreenElement')
      Reflect.deleteProperty(document, 'exitFullscreen')
    })

    async function mountPreview() {
      const { wrapper, signedIn } = await mountPages('/project/alice/First%20flight')
      await vi.waitFor(() => expect(wrapper.findComponent(ProjectRunnerSurface).exists()).toBe(true))
      const surface = wrapper.getComponent(ProjectRunnerSurface)
      const enter = wrapper.get('button[aria-label="Enter full screen button"]')
      const change = (active: boolean) => {
        Object.defineProperty(document, 'fullscreenElement', {
          configurable: true,
          value: active ? surface.element : null
        })
        surface.element.dispatchEvent(new Event('fullscreenchange', { bubbles: true }))
      }
      const request = vi.fn(async () => change(true))
      const exit = vi.fn(async () => change(false))
      Object.defineProperty(surface.element, 'requestFullscreen', { configurable: true, value: request })
      Object.defineProperty(document, 'exitFullscreen', { configurable: true, value: exit })
      const button = (name: string) => surface.get(`button[aria-label="${name}"]`)
      return { surface, enter, button, request, exit, change, signedIn }
    }

    it('keeps the game mounted and stopped until Run, then preserves playback across browser exit', async () => {
      const { surface, enter, request, button, change } = await mountPreview()
      const iframe = surface.get('iframe').element
      const runner = surface.vm.$.exposed as InstanceType<typeof ProjectRunnerSurface>
      const run = vi.spyOn(runner, 'run').mockResolvedValue('files-hash')
      const rerun = vi.spyOn(runner, 'rerun').mockResolvedValue('files-hash')
      const stop = vi.spyOn(runner, 'stop').mockResolvedValue()
      await enter.trigger('click', { detail: 0 })
      await flushPromises()
      expect(request).toHaveBeenCalledExactlyOnceWith({ navigationUI: 'hide' })
      expect(run).not.toHaveBeenCalled()
      await button('Run button').trigger('click')
      await flushPromises()
      expect(run).toHaveBeenCalledOnce()
      await button('Rerun').trigger('click')
      await flushPromises()
      expect(rerun).toHaveBeenCalledOnce()
      await button('Stop').trigger('click')
      await flushPromises()
      expect(stop).toHaveBeenCalledOnce()
      expect(document.fullscreenElement).toBe(surface.element)
      await button('Run').trigger('click')
      await flushPromises()
      expect(run).toHaveBeenCalledTimes(2)
      const focusOpener = vi.spyOn(enter.element as HTMLButtonElement, 'focus')
      change(false)
      await flushPromises()
      expect(surface.props('runnerState')).toBe('running')
      expect(surface.get('iframe').element).toBe(iframe)
      expect(focusOpener).not.toHaveBeenCalled()
    })

    it.each([
      ['keyboard', 0],
      ['pointer', 1]
    ] as const)('delegates focus to the runner without focusing the toolbar on %s entry', async (_, detail) => {
      const { surface, enter, button } = await mountPreview()
      const runner = surface.getComponent(ProjectRunner).vm.$.exposed as InstanceType<typeof ProjectRunner>
      const focus = vi.spyOn(runner, 'focus')
      await enter.trigger('click', { detail })
      await flushPromises()
      expect(focus).toHaveBeenCalledOnce()
      expect(document.activeElement).not.toBe(button('Run').element)
    })

    it('focuses the game canvas when entering fullscreen during a run', async () => {
      const { surface, enter } = await mountPreview()
      const runner = surface.getComponent(ProjectRunner)
      const doc = runner.get('iframe').element.contentDocument!
      const canvas = doc.createElement('canvas')
      canvas.id = 'game-canvas'
      canvas.tabIndex = 0
      doc.body.append(canvas)
      runner.vm.$.exposed!.state.value = { type: 'running' }
      await flushPromises()
      expect(doc.activeElement).not.toBe(canvas)

      await enter.trigger('click')
      await flushPromises()
      expect(document.fullscreenElement).toBe(surface.element)
      expect(doc.activeElement).toBe(canvas)
    })

    it('renders toolbar tooltips inside the fullscreen preview', async () => {
      const { surface, enter, button } = await mountPreview()
      await enter.trigger('click', { detail: 1 })
      await button('Exit full screen').trigger('mouseenter')
      await vi.waitFor(() => expect(surface.text()).toContain('Exit full screen'), { timeout: 2000 })
    })

    it('keeps sign-in required for the toolbar and exits to the initial preview', async () => {
      const { surface, enter, button, exit, signedIn } = await mountPreview()
      const project = surface.props('project')
      assert.instanceOf(project, GameProject)
      project.stage.setCode('var player ai.Player')
      const signIn = vi.spyOn(signedIn, 'signIn').mockResolvedValue()
      await enter.trigger('click', { detail: 1 })
      await button('Run').trigger('click')
      expect(signIn).toHaveBeenCalledOnce()
      expect(surface.text()).toContain('This game requires sign-in before playing')
      await button('Exit full screen').trigger('click')
      await flushPromises()
      expect(exit).toHaveBeenCalledOnce()
      expect(surface.props('runnerState')).toBe('initial')
    })

    it('shows errors in the current preview when entering or exiting is denied', async () => {
      const { surface, enter, request, button, exit } = await mountPreview()
      request.mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'))
      await enter.trigger('click')
      await flushPromises()
      expect(document.body.textContent).toContain('Failed to enter full screen')
      expect(button('Run button').isVisible()).toBe(true)
      await enter.trigger('click')
      exit.mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'))
      await button('Exit full screen').trigger('click')
      await flushPromises()
      expect(surface.text()).toContain('Failed to exit full screen')
      await button('Exit full screen').trigger('click')
      await flushPromises()
      expect(document.fullscreenElement).toBeNull()
      expect(surface.text()).not.toContain('Failed to exit full screen')
    })
  })

  it('records views using local identity while user information is still loading', async () => {
    await signIn()
    vi.mocked(userApis.getSignedInUser).mockReturnValue(new Promise(() => {}))
    const { wrapper } = await mountPages('/project/alice/First%20flight')
    const errorHandler = vi.fn()
    wrapper.vm.$.appContext.config.errorHandler = errorHandler
    await vi.waitFor(() => expect(wrapper.find('h2').text()).toBe('First flight'))
    await flushPromises()
    wrapper.unmount()
    await flushPromises()
    expect(projectApis.recordProjectView).toHaveBeenCalledExactlyOnceWith('alice', 'First flight')
    expect(errorHandler).not.toHaveBeenCalled()
  })

  it('records views on project changes rather than authentication changes', async () => {
    const { wrapper, router } = await mountPages('/project/alice/First%20flight')
    await vi.waitFor(() => expect(wrapper.find('h2').text()).toBe('First flight'))
    await flushPromises()
    expect(projectApis.recordProjectView).not.toHaveBeenCalled()
    await signIn()
    await flushPromises()
    expect(projectApis.recordProjectView).not.toHaveBeenCalled()
    await router.push('/project/alice/Next')
    await vi.waitFor(() => expect(projectApis.recordProjectView).toHaveBeenCalledWith('alice', 'Next'))
    expect(projectApis.recordProjectView).toHaveBeenCalledOnce()
  })

  it('loads a public project with its description, instructions and release history', async () => {
    const { wrapper } = await mountPages('/project/alice/First%20flight')
    await vi.waitFor(() => expect(wrapper.find('h2').text()).toBe('First flight'))
    expect(wrapper.text()).toContain('A game about exploring')
    expect(wrapper.text()).toContain('Use the arrow keys')
    await vi.waitFor(() => expect(wrapper.text()).toContain('No release history yet'))
    expect(wrapper.get('button[aria-label="Run button"]').text()).toContain('Run')
    await wrapper.get('button[aria-label="Share button"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Sharing link input"] input').exists()).toBe(true))
    const link = wrapper.get<HTMLInputElement>('[aria-label="Sharing link input"] input').element.value
    expect(link).toBe(`${location.origin}/project/alice/First%20flight`)
    await wrapper.get('button[aria-label="Copy button"]').trigger('click')
    await vi.waitFor(async () => expect(await navigator.clipboard.readText()).toBe(link))
  })

  it('remixes a public project and opens the new project in the editor', async () => {
    await signIn()
    vi.mocked(projectApis.isProjectNameTaken).mockResolvedValue(false)
    vi.mocked(projectApis.addProject).mockResolvedValue(makeProject('My-remix'))
    vi.mocked(releaseApis.listProjectReleases).mockResolvedValue({
      total: 1,
      data: [
        {
          id: 'release',
          projectFullName: 'bob/Space',
          name: '1.0.0',
          description: 'First release',
          files: {},
          thumbnail: '',
          remixCount: 0,
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z'
        }
      ]
    })
    const { wrapper, router } = await mountPages('/project/bob/Space')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Remix button"]').exists()).toBe(true))
    await wrapper.get('[aria-label="Remix button"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Create project modal"]').exists()).toBe(true))
    const modal = wrapper.get('[aria-label="Create project modal"]')
    await modal.get('[aria-label="Project name input"] input').setValue('My-remix')
    await modal.get('form').trigger('submit')
    await vi.waitFor(() =>
      expect(projectApis.addProject).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'My-remix', remixSource: 'bob/Space' })
      )
    )
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/editor/alice/My-remix/sprites'))
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Stage overview"]').exists()).toBe(true), { timeout: 4000 })
  })

  async function runGame(wrapper: Awaited<ReturnType<typeof mountPages>>['wrapper']) {
    const surface = wrapper.getComponent(ProjectRunnerSurface)
    const game = surface.props('project')
    const iframe = surface.get('iframe').element
    const runner = surface.vm.$.exposed as InstanceType<typeof ProjectRunnerSurface>
    vi.spyOn(runner, 'run').mockResolvedValue('files-hash')
    await surface.get('button[aria-label="Run button"]').trigger('click')
    await vi.waitFor(() => expect(surface.props('runnerState')).toBe('running'))
    return function expectSameGameRunning() {
      const current = wrapper.getComponent(ProjectRunnerSurface)
      expect(current.props('project')).toBe(game)
      expect(current.get('iframe').element).toBe(iframe)
      expect(current.props('runnerState')).toBe('running')
    }
  }

  it('keeps the game running after unpublish and loads the draft on reopening', async () => {
    await signIn()
    const data = makeProject('Space')
    data.latestRelease = {
      id: 'release',
      projectFullName: 'alice/Space',
      name: '1.0.0',
      description: 'First release',
      files: {},
      thumbnail: 'data:image/png;base64,AA==',
      remixCount: 0,
      createdAt: data.createdAt,
      updatedAt: data.updatedAt
    }
    vi.mocked(projectApis.getProject).mockResolvedValueOnce(data)
    const draft = { ...data, visibility: projectApis.Visibility.Private, revision: 2 }
    vi.mocked(projectApis.updateProject).mockResolvedValueOnce(draft)
    const path = '/project/alice/Space'
    const { wrapper } = await mountPages(path)
    await vi.waitFor(() => expect(wrapper.getComponent(ProjectRunnerSurface).props('project').thumbnail).not.toBeNull())
    const expectSameGameRunning = await runGame(wrapper)
    vi.mocked(releaseApis.listProjectReleases).mockClear()
    await wrapper.get('[aria-label="More options button"]').trigger('click')
    const option = '[aria-label="Unpublish option"]'
    await vi.waitFor(() => expect(wrapper.find(option).exists()).toBe(true))
    await wrapper.get(option).trigger('click')
    const confirmation = () =>
      wrapper.findAll('[role="dialog"]').find((item) => item.text().includes('Unpublish project'))
    await vi.waitFor(() => expect(confirmation()).toBeDefined())
    await confirmation()!.get('[aria-label="Confirm button"]').trigger('click')
    await vi.waitFor(() => expect(projectApis.updateProject).toHaveBeenCalled())
    await vi.waitFor(() => expect(releaseApis.listProjectReleases).toHaveBeenCalled())
    expectSameGameRunning()

    wrapper.unmount()
    vi.mocked(projectApis.getProject).mockResolvedValueOnce(draft)
    const reopened = await mountPages(path)
    await vi.waitFor(() =>
      expect(reopened.wrapper.getComponent(ProjectRunnerSurface).props('project').thumbnail).toBeNull()
    )
  })

  it('refreshes details after likes and unlikes without replacing the running game', async () => {
    await signIn()
    let liking = false
    vi.mocked(projectApis.isLiking).mockImplementation(async () => liking)
    vi.mocked(projectApis.likeProject).mockImplementation(async () => {
      liking = true
    })
    vi.mocked(projectApis.unlikeProject).mockImplementation(async () => {
      liking = false
    })
    const { wrapper } = await mountPages('/project/bob/Space')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Like button"]').exists()).toBe(true))
    const like = wrapper.get('[aria-label="Like button"]')
    const expectSameGameRunning = await runGame(wrapper)
    const updated = { ...makeProject('Space'), owner: 'bob', displayName: 'Updated', revision: 2 }
    vi.mocked(projectApis.getProject).mockResolvedValueOnce(updated)
    await like.trigger('click')
    await vi.waitFor(() => expect(projectApis.likeProject).toHaveBeenCalledWith('bob', 'Space'))
    await vi.waitFor(() => expect(like.classes()).toContain('text-red-main!'))
    await vi.waitFor(() => expect(wrapper.get('h2').text()).toBe('Updated'))
    vi.mocked(projectApis.getProject).mockResolvedValueOnce({ ...updated, displayName: 'Updated again', revision: 3 })
    await like.trigger('click')
    await vi.waitFor(() => expect(projectApis.unlikeProject).toHaveBeenCalledWith('bob', 'Space'))
    await vi.waitFor(() => expect(like.classes()).not.toContain('text-red-main!'))
    await vi.waitFor(() => expect(wrapper.get('h2').text()).toBe('Updated again'))
    expectSameGameRunning()
  })

  it.each([projectApis.ProjectType.GuidedLesson, projectApis.ProjectType.PlaygroundLesson])(
    'shows the current title and published cover of a %s and links to learning',
    async (type) => {
      await signIn()
      const project = makeProject('First lesson')
      vi.mocked(projectApis.getProject).mockResolvedValue({
        ...project,
        type,
        displayName: 'Meet the sprites',
        description: 'Learn to move a sprite.',
        thumbnail: 'data:text/plain,draft-cover',
        latestRelease: {
          id: 'release-1',
          name: '1.0.0',
          projectFullName: 'alice/First lesson',
          createdAt: project.createdAt,
          updatedAt: project.updatedAt,
          description: '',
          thumbnail: 'data:text/plain,published-cover',
          files: {},
          remixCount: 0
        }
      })
      const { wrapper, router } = await mountPages('/project/alice/First%20lesson')
      await vi.waitFor(() => expect(wrapper.get('h1').text()).toBe('Meet the sprites'))
      expect(wrapper.text()).toContain('Alice')
      expect(wrapper.text()).toContain('Learn to move a sprite.')
      await vi.waitFor(async () => {
        const url = wrapper.get<HTMLImageElement>('img[src^="blob:"]').element.src
        expect(await (await fetch(url)).text()).toBe('published-cover')
      })

      const navigate = vi.spyOn(router, 'push').mockResolvedValue()
      await wrapper.get('button[aria-label="Edit button"]').trigger('click')
      expect(navigate).toHaveBeenCalledWith({ path: '/editor/alice/First%20lesson', query: {} })
      expect(wrapper.find('button[aria-label="Start learning button"]').exists()).toBe(false)
    }
  )
})
