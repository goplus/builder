import { flushPromises } from '@vue/test-utils'
import saveAs from 'file-saver'
import { onTestFinished, beforeAll, describe, expect, it, vi, beforeEach } from 'vitest'
// Register page-test mocks before loading modules that use them.
import { makeProject, mountPages, setupPageTests, mockProjectUploads, signIn } from '../test'
import * as fileUtils from '@/utils/file'
import { getCourse, listAllCourseLessons } from '@/apis/course'
import {
  getProject,
  ProjectExtraSettingsSource,
  ProjectType,
  updateProject,
  Visibility,
  type ProjectRecordData
} from '@/apis/project'
import { createProjectRelease } from '@/apis/project-release'
import { getSignedInUser } from '@/apis/user'
import { defaultProjectMetadata } from '@/models/project'
import { fromConfig, fromText, toConfig, toText, type Files } from '@/models/common/file'
import { xbpHelpers } from '@/models/common/xbp'
import * as cloud from '@/models/common/cloud/file'
import { LocalBackup } from '@/models/common/cloud/local-backup'
import * as courseStore from '@/stores/course'
import { UIDetailedLoading, UIError } from '@/components/ui'
import LessonEditorStateProvider from '@/components/editor/common/lesson/LessonEditorStateProvider.vue'
import LessonProjectEditorNavbar from '@/components/editor/common/lesson/LessonProjectEditorNavbar.vue'
import { CloudEditing, EditingMode } from '@/components/editor/common/editing'
import EditorHistoryButtons from '@/components/editor/common/navbar/EditorHistoryButtons.vue'
import GameEditorStateProvider from '@/components/editor/game/GameEditorStateProvider.vue'
import { XGoLSPClient } from '@/components/xgo-code-editor'

vi.mock('file-saver', () => ({ default: vi.fn() }))

describe('editor project selection', () => {
  setupPageTests()
  beforeEach(mockProjectUploads)

  const autoSaveDelay = 1500
  const overlayNavbar = '[inert] + * > nav'

  beforeAll(async () => {
    // Load the editor modules before timing assertions about the mounted routes.
    await Promise.all([
      import('@/components/editor/game/GameProjectEditorPage.vue'),
      import('@/components/editor/guided-lesson/GuidedLessonProjectEditorPage.vue'),
      import('@/components/editor/playground-lesson/PlaygroundLessonProjectEditorPage.vue')
    ])
  })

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
    const { wrapper, router } = await mountPages('/editor/' + owner.toUpperCase() + '/SAMPLE')
    await vi.waitFor(() =>
      expect(router.currentRoute.value.params).toMatchObject({ ownerNameInput: owner, projectNameInput: 'sample' })
    )
    await vi.waitFor(
      () => expect(wrapper.getComponent(GameEditorStateProvider).props('state').project.stage.code).toBe(code),
      {
        timeout: 6000
      }
    )
    const state = wrapper.getComponent(GameEditorStateProvider).props('state')
    const { project, editing } = state
    expect(LocalBackup.prototype.load).toHaveBeenCalledWith(expect.any(AbortSignal))
    expect(state.cloudRecord?.data.revision).toBe(sample.revision)
    expect(project.key).toBe('project:' + sample.id)
    expect(project.export().metadata).not.toHaveProperty('owner')
    expect(editing.mode).toBe(owner === 'alice' ? EditingMode.AutoSave : EditingMode.EffectFree)
  })

  it('disposes a dirty release session before the project owner can autosave in the same tab', async () => {
    const sample = makeProject('sample')
    const project = {
      ...sample,
      files: { 'main.spx': 'data:text/plain,working%20game' },
      latestRelease: {
        id: 'first-release',
        name: 'v1.0.0',
        createdAt: sample.createdAt,
        updatedAt: sample.updatedAt,
        projectFullName: 'alice/sample',
        description: '',
        remixCount: 0,
        files: { 'main.spx': 'data:text/plain,released%20game' },
        thumbnail: ''
      }
    }
    let finishOwnerLoad!: (data: ProjectRecordData) => void
    const ownerLoad = new Promise<ProjectRecordData>((resolve) => (finishOwnerLoad = resolve))
    vi.mocked(getProject)
      .mockResolvedValueOnce(project)
      .mockImplementationOnce(() => ownerLoad)
      .mockResolvedValue(project)
    const save = vi.mocked(updateProject).mockImplementation(async (owner, name) => {
      const record = await getProject(owner, name)
      return { ...record, revision: record.revision + 1 }
    })
    const { wrapper } = await mountPages('/editor/alice/sample/stage/code')
    const getState = () => wrapper.getComponent(GameEditorStateProvider).props('state')
    await vi.waitFor(() => expect(getState().project.stage.code).toBe('released game'), { timeout: 6000 })
    const visitor = getState()
    expect(visitor.editing.mode).toBe(EditingMode.EffectFree)
    visitor.project.stage.setCode('visitor edit')
    await vi.waitFor(() => expect(visitor.editing.dirty).toBe(true))

    try {
      // The sign-in helper writes credentials and dispatches the same storage event as a sign-in from another tab.
      await signIn()
      await vi.waitFor(() => expect(getProject).toHaveBeenCalledTimes(2))
      await vi.waitFor(() => expect(visitor.isDisposed).toBe(true))
      expect(save).not.toHaveBeenCalled()
    } finally {
      finishOwnerLoad(project)
    }

    await vi.waitFor(() => expect(getState().project.stage.code).toBe('working game'), { timeout: 6000 })
    const owner = getState()
    expect(owner.editing.mode).toBe(EditingMode.AutoSave)
    owner.project.stage.setCode('owner edit')
    await vi.waitFor(() => expect(owner.editing.saving).not.toBeNull())
    await owner.editing.flushSaving()
    expect(save).toHaveBeenCalledOnce()
    const saved = cloud.getFiles(save.mock.calls[0][2].files!)
    expect(await toText(saved['main.spx']!)).toBe('owner edit')
  })

  it('mounts the Game editor while its project address is being corrected', async () => {
    await signIn()
    const sample = makeProject('sample')
    let finishProject!: (project: ProjectRecordData) => void
    vi.mocked(getProject)
      .mockImplementationOnce(() => new Promise((resolve) => (finishProject = resolve)))
      .mockResolvedValue(sample)

    const { wrapper, router } = await mountPages('/editor/ALICE/SAMPLE/stage/code?source=test#anchor')
    let finishNavigation!: () => void
    const navigation = new Promise<void>((resolve) => (finishNavigation = resolve))
    const removeGuard = router.beforeEach(() => navigation)
    const getState = () => wrapper.getComponent(GameEditorStateProvider).props('state')

    let initialState: ReturnType<typeof getState>
    try {
      finishProject(sample)
      await vi.waitFor(() => expect(getState()).toBeDefined())
      expect(router.currentRoute.value.fullPath).toBe('/editor/ALICE/SAMPLE/stage/code?source=test#anchor')
      initialState = getState()
    } finally {
      removeGuard()
      finishNavigation()
    }

    await vi.waitFor(() =>
      expect(router.currentRoute.value.fullPath).toBe('/editor/alice/sample/stage/code?source=test#anchor')
    )
    await vi.waitFor(() => expect(getState()).not.toBe(initialState))
    expect(initialState.isDisposed).toBe(true)
  })

  it('labels editor startup at 50% until the editor reports its own description', async () => {
    await signIn()
    vi.mocked(getProject).mockResolvedValue({ ...makeProject('lesson'), type: ProjectType.GuidedLesson })
    // Keep both lesson queries pending so editor initialization stays at zero.
    vi.mocked(getCourse).mockReturnValueOnce(new Promise(() => {}))
    const load = vi.spyOn(CloudEditing.prototype, 'loadProject').mockReturnValueOnce(new Promise(() => {}))
    onTestFinished(() => load.mockRestore())
    const { wrapper } = await mountPages('/editor/alice/lesson?course=space')
    const loading = () => wrapper.getComponent(UIDetailedLoading)
    await vi.waitFor(() => expect(loading().props('percentage')).toBe(0.5))
    expect(loading().text()).toContain('Loading editor...')
    await vi.waitFor(() => expect(load).toHaveBeenCalled())
    load.mock.calls[0][0].reporter.report(0.2, { en: 'Loading lesson...', zh: '加载课时中...' })
    await vi.waitFor(() => expect(loading().text()).toContain('Loading lesson...'))
  })

  it('retries a failed project load from the startup overlay', async () => {
    await signIn()
    vi.mocked(getProject).mockRejectedValueOnce(new Error('Project unavailable')).mockResolvedValue(makeProject('game'))

    const { wrapper } = await mountPages('/editor/alice/game')
    await vi.waitFor(() => expect(wrapper.getComponent(UIError).text()).toContain('Failed to load project'))
    await wrapper.getComponent(UIError).get('button').trigger('click')
    await vi.waitFor(() => expect(wrapper.find(overlayNavbar).exists()).toBe(false))
    expect(wrapper.getComponent(GameEditorStateProvider).props('state').cloudRecord?.data.name).toBe('game')
  })

  it('retries a code editor construction failure with a fresh instance', async () => {
    await signIn()
    const clients = vi.spyOn(XGoLSPClient.prototype, 'init').mockImplementationOnce(() => {
      throw new Error('Initialization failed')
    })

    const { wrapper } = await mountPages('/editor/alice/game')
    await vi.waitFor(() => expect(wrapper.getComponent(UIError).text()).toContain('Failed to initialize code editor'))
    expect(clients.mock.contexts[0]).toMatchObject({ isDisposed: true })
    await wrapper.getComponent(UIError).get('button').trigger('click')
    await vi.waitFor(() => expect(wrapper.find(overlayNavbar).exists()).toBe(false))
    expect(clients).toHaveBeenCalledTimes(2)
    expect(clients.mock.contexts[1]).not.toBe(clients.mock.contexts[0])
    expect(getProject).toHaveBeenCalledOnce()
  })

  it.each([ProjectType.GuidedLesson, ProjectType.PlaygroundLesson])(
    'keeps one startup screen for %s and retries a failed course load',
    async (type) => {
      await signIn()
      let finishProject!: (project: ProjectRecordData) => void
      vi.mocked(getProject).mockImplementationOnce(() => new Promise((resolve) => (finishProject = resolve)))
      let failCourse!: (error: Error) => void
      vi.mocked(getCourse).mockImplementationOnce(() => new Promise((_, reject) => (failCourse = reject)))

      const { wrapper, router } = await mountPages('/editor/alice/lesson?course=space')
      const navbar = wrapper.get(overlayNavbar).element
      const loading = wrapper.getComponent(UIDetailedLoading)
      finishProject({
        ...makeProject('lesson'),
        displayName: 'First steps',
        type,
        files:
          type === ProjectType.GuidedLesson
            ? {
                'index.json': 'data:application/json,%7B%22entrypoint%22%3A%22%2F%22%7D',
                'prompt.md': 'data:text/plain,Hi'
              }
            : {
                'index.json':
                  'data:application/json,' +
                  encodeURIComponent(
                    JSON.stringify({ project: { type: 'spx', root: 'project' }, inEditorPath: '', copilotContext: '' })
                  ),
                'main_lesson.gox': 'data:text/plain,onStart%20%3D%3E%20%7B%7D',
                'project/assets/index.json': 'data:application/json,%7B%7D'
              }
      })
      await vi.waitFor(() => expect(getCourse).toHaveBeenCalled())
      expect(wrapper.get(overlayNavbar).element).toBe(navbar)
      expect(navbar.textContent).not.toContain('First steps')
      expect(navbar.querySelector('.auto-save-state-icon')).toBeNull()
      expect(wrapper.getComponent(UIDetailedLoading).element).toBe(loading.element)

      failCourse(new Error('Course unavailable'))
      await vi.waitFor(() => expect(wrapper.findComponent(UIError).exists()).toBe(true))
      await wrapper.getComponent(UIError).get('button').trigger('click')
      await vi.waitFor(() => expect(wrapper.find(overlayNavbar).exists()).toBe(false))
      expect(wrapper.getComponent(LessonProjectEditorNavbar).text()).toContain('First steps')

      const { editing, course } = wrapper.getComponent(LessonEditorStateProvider).props('state')
      const nextCourse = { ...course!, id: 'another-course' }
      let finishCourse!: (value: typeof nextCourse) => void
      vi.mocked(getCourse).mockImplementationOnce(() => new Promise((resolve) => (finishCourse = resolve)))
      await router.push({ query: { course: nextCourse.id } })
      await vi.waitFor(() => expect(wrapper.get(overlayNavbar).isVisible()).toBe(true))
      finishCourse(nextCourse)
      await vi.waitFor(() =>
        expect(wrapper.getComponent(LessonEditorStateProvider).props('state').course?.id).toBe(nextCourse.id)
      )
      expect(wrapper.getComponent(LessonEditorStateProvider).props('state').editing).toBe(editing)
      expect(wrapper.find(overlayNavbar).exists()).toBe(false)
    }
  )

  it('restores and saves the local draft for the lesson being opened', async () => {
    await signIn()
    const lesson = {
      ...makeProject('lesson'),
      type: ProjectType.GuidedLesson,
      files: {
        'index.json': 'data:application/json,%7B%22entrypoint%22%3A%22%2F%22%7D',
        'prompt.md': 'data:text/plain,Cloud'
      }
    }
    vi.mocked(getProject).mockResolvedValue(lesson)
    vi.mocked(LocalBackup.prototype.load).mockResolvedValue({
      record: lesson,
      project: {
        metadata: { ...defaultProjectMetadata, type: lesson.type },
        files: {
          'index.json': fromConfig('index.json', { entrypoint: '/' }),
          'prompt.md': fromText('prompt.md', 'Restored draft')
        }
      }
    })
    vi.mocked(updateProject).mockImplementation(async (_owner, _name, changes) => ({
      ...lesson,
      ...changes,
      revision: lesson.revision + 1
    }))

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    onTestFinished(() => {
      vi.useRealTimers()
    })
    const { wrapper } = await mountPages('/editor/alice/lesson')
    await vi.waitFor(() =>
      expect(wrapper.get<HTMLTextAreaElement>('[aria-label="Prompt input"] textarea').element.value).toBe(
        'Restored draft'
      )
    )
    expect(LocalBackup.prototype.load).toHaveBeenCalledWith(expect.any(AbortSignal))
    await vi.advanceTimersByTimeAsync(autoSaveDelay)
    await vi.waitFor(() => expect(updateProject).toHaveBeenCalledOnce(), { timeout: 4000 })
    expect(vi.mocked(updateProject).mock.lastCall?.[2].files?.['prompt.md']).toContain('Restored')
  })

  it('lets a non-owner edit the released Guided lesson temporarily', async () => {
    await signIn({ canManageCourses: true })
    const lesson = {
      ...makeProject('lesson'),
      owner: 'bob',
      type: ProjectType.GuidedLesson,
      visibility: Visibility.Public,
      files: {
        'index.json': 'data:application/json,%7B%22entrypoint%22%3A%22%2F%22%7D',
        'prompt.md': 'data:text/plain,Unreleased'
      }
    }
    vi.mocked(getProject).mockResolvedValue({
      ...lesson,
      latestRelease: {
        id: 'release',
        name: '1.0.0',
        projectFullName: 'bob/lesson',
        createdAt: lesson.createdAt,
        updatedAt: lesson.updatedAt,
        description: '',
        thumbnail: '',
        remixCount: 0,
        files: { ...lesson.files, 'prompt.md': 'data:text/plain,Released' }
      }
    })
    vi.mocked(LocalBackup.prototype.load).mockResolvedValue({
      record: { owner: 'alice', name: 'game' },
      project: { metadata: { ...defaultProjectMetadata }, files: {} }
    })
    const { wrapper, router } = await mountPages('/editor/bob/lesson')
    const promptSelector = '[aria-label="Prompt input"] textarea'
    await vi.waitFor(() => expect(wrapper.get<HTMLTextAreaElement>(promptSelector).element.value).toBe('Released'))
    const { editing, cloudRecord } = wrapper.getComponent(LessonEditorStateProvider).props('state')
    expect(cloudRecord.data.revision).toBe(lesson.revision)
    expect(editing.mode).toBe(EditingMode.EffectFree)
    expect(LocalBackup.prototype.clear).toHaveBeenCalledOnce()
    expect(LocalBackup.prototype.load).toHaveBeenCalledWith(expect.any(AbortSignal))
    expect(wrapper.find('[aria-label="Publish button"]').exists()).toBe(false)
    expect(wrapper.find('[aria-label="Project display name trigger"]').exists()).toBe(false)
    await wrapper.get(promptSelector).setValue('My temporary edit')
    void router.push('/project/bob/lesson')
    const confirmation = () =>
      wrapper.findAll('[role="dialog"]').find((dialog) => dialog.text().includes('Project edits will not be saved'))
    await vi.waitFor(() => expect(confirmation()).toBeDefined())
    expect(updateProject).not.toHaveBeenCalled()
    await confirmation()!.get('[aria-label="Confirm button"]').trigger('click')
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/project/bob/lesson'))
  })

  it('lets a signed-out visitor open a public Playground lesson editor', async () => {
    const lesson = {
      ...makeProject('lesson'),
      owner: 'bob',
      type: ProjectType.PlaygroundLesson,
      visibility: Visibility.Public,
      files: {
        'index.json':
          'data:application/json,' +
          encodeURIComponent(
            JSON.stringify({ project: { type: 'spx', root: 'project' }, inEditorPath: '', copilotContext: '' })
          ),
        'main_lesson.gox': 'data:text/plain,onStart%20%3D%3E%20%7B%7D',
        'project/assets/index.json': 'data:application/json,%7B%7D'
      }
    }
    vi.mocked(getProject).mockResolvedValue(lesson)
    const { wrapper } = await mountPages('/editor/bob/lesson')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Preview button"]').exists()).toBe(true))
    expect(wrapper.find('[aria-label="Publish button"]').exists()).toBe(false)
    expect(LocalBackup.prototype.load).toHaveBeenCalledWith(expect.any(AbortSignal))
    expect(updateProject).not.toHaveBeenCalled()
  })

  it.each([ProjectType.GuidedLesson, ProjectType.PlaygroundLesson])(
    'switches between %s course members',
    async (type) => {
      await signIn()
      const lesson = (name: string): ProjectRecordData => ({
        ...makeProject(name),
        id: name.replace('project-', ''),
        type,
        files:
          type === ProjectType.GuidedLesson
            ? {
                'index.json': 'data:application/json,%7B%22entrypoint%22%3A%22%2F%22%7D',
                'prompt.md': 'data:text/plain,prompt'
              }
            : {
                'index.json':
                  'data:application/json,' +
                  encodeURIComponent(
                    JSON.stringify({ project: { type: 'spx', root: 'project' }, inEditorPath: '', copilotContext: '' })
                  ),
                'main_lesson.gox': 'data:text/plain,onStart%20%3D%3E%20%7B%7D',
                'project/assets/index.json': 'data:application/json,%7B%7D'
              }
      })
      vi.mocked(getProject).mockImplementation(async (_owner, name) => lesson(name))
      vi.mocked(updateProject).mockImplementation(async (owner, name) => {
        const record = await getProject(owner, name)
        return { ...record, revision: record.revision + 1 }
      })
      const { wrapper, router } = await mountPages('/editor/alice/project-first-flight?course=space')
      const trigger = '[aria-label="Lesson list button"]'
      await vi.waitFor(() => expect(wrapper.find(trigger).exists()).toBe(true))
      const pathInput = () => wrapper.get<HTMLInputElement>('input[placeholder="/sprites/Lita/code"]')
      const undo = () => wrapper.get<HTMLButtonElement>('[aria-label="Undo button"]')
      if (type === ProjectType.PlaygroundLesson) {
        await pathInput().setValue('/stage')
        await vi.waitFor(() => expect(undo().element.disabled).toBe(false))
      }
      await wrapper.get(trigger).trigger('click')
      const landing = () =>
        [...document.querySelectorAll<HTMLElement>('li[role="button"]')].find((row) =>
          row.textContent?.includes('Landing')
        )
      await vi.waitFor(() => expect(landing()).toBeDefined())
      landing()!.click()
      await vi.waitFor(() =>
        expect(router.currentRoute.value.fullPath).toBe('/editor/alice/project-landing?course=space')
      )
      if (type === ProjectType.PlaygroundLesson) {
        await vi.waitFor(() => expect(pathInput().element.value).toBe(''))
        expect(undo().element.disabled).toBe(true)
      }
    }
  )

  it('starts learning a Guided lesson from its navbar with the current course', async () => {
    await signIn()
    vi.mocked(getProject).mockResolvedValue({
      ...makeProject('project-first-flight'),
      type: ProjectType.GuidedLesson,
      files: {
        'index.json': 'data:application/json,%7B%22entrypoint%22%3A%22%2F%22%7D',
        'prompt.md': 'data:text/plain,prompt'
      }
    })
    const { wrapper, router } = await mountPages('/editor/alice/project-first-flight?course=space')
    const startPath = '/project/alice/project-first-flight/start?course=space'
    const navigate = vi.fn()
    router.beforeEach((to) => {
      navigate(to.fullPath)
      return to.fullPath !== startPath
    })
    const button = '[aria-label="Preview button"]'
    await vi.waitFor(() => expect(wrapper.get(button).text()).toBe('Preview'))
    await wrapper.get(button).trigger('click')
    await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith(startPath))
  })

  it('keeps the lesson editable when the URL names an unrelated course', async () => {
    await signIn()
    vi.mocked(getProject).mockResolvedValue({
      ...makeProject('lesson'),
      type: ProjectType.GuidedLesson,
      files: {
        'index.json': 'data:application/json,%7B%22entrypoint%22%3A%22%2F%22%7D',
        'prompt.md': 'data:text/plain,prompt'
      }
    })
    const { wrapper, router } = await mountPages('/editor/alice/lesson?course=space')
    const lessonList = () => wrapper.find('[aria-label="Lesson list button"]')
    await vi.waitFor(() => expect(lessonList().exists()).toBe(true))
    expect(wrapper.find('[aria-label="Preview button"]').exists()).toBe(false)
    expect(wrapper.get<HTMLTextAreaElement>('[aria-label="Prompt input"] textarea').element.value).toBe('prompt')
    expect(getCourse).toHaveBeenCalledWith('space', expect.any(AbortSignal))
    await router.replace({ query: {} })
    await vi.waitFor(() => {
      expect(wrapper.get<HTMLTextAreaElement>('[aria-label="Prompt input"] textarea').element.value).toBe('prompt')
      expect(lessonList().exists()).toBe(false)
    })
  })

  it('opens details, changes the cover and edits the title inline from the Playground navbar', async () => {
    await signIn()
    const invalidateLessons = vi.fn()
    vi.spyOn(courseStore, 'useLessonChangesInCourse').mockReturnValue({ invalidateLessons })
    const path = '/editor/alice/first-flight?course=space#editor'
    const initialCover = 'data:image/png;base64,AQ=='
    const updatedCover = 'kodo://test/new-cover.png'
    const lesson: ProjectRecordData = {
      ...makeProject('first-flight'),
      displayName: 'First flight',
      type: ProjectType.PlaygroundLesson,
      thumbnail: initialCover,
      files: {
        'index.json':
          'data:application/json,' +
          encodeURIComponent(
            JSON.stringify({ project: { type: 'spx', root: 'project' }, inEditorPath: '', copilotContext: '' })
          ),
        'main_lesson.gox': 'data:text/plain,onStart%20%3D%3E%20%7B%7D',
        'project/assets/index.json':
          'data:application/json,' + encodeURIComponent(JSON.stringify({ fontPreferences: ['default'] }))
      }
    }
    vi.mocked(getProject).mockResolvedValue(lesson)
    vi.mocked(listAllCourseLessons).mockResolvedValue([lesson])
    vi.mocked(getCourse).mockResolvedValue({
      ...lesson,
      id: 'space',
      kind: 'playground',
      title: 'Space adventures',
      order: 0,
      units: [],
      lessons: ['alice/first-flight']
    })
    let revision = lesson.revision
    vi.mocked(updateProject).mockImplementation(async (_owner, _name, changes) => ({
      ...lesson,
      ...changes,
      revision: ++revision
    }))
    vi.spyOn(cloud, 'selectFileWithUploadLimit').mockResolvedValue(new File(['cover'], 'new-cover.png'))
    const upload = vi.spyOn(cloud, 'saveFile').mockResolvedValue(updatedCover)

    const { wrapper, router } = await mountPages('/editor/ALICE/FIRST-FLIGHT?course=space#editor')
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe(path))
    await vi.waitFor(() => expect(wrapper.get('nav').text()).toContain('First flight'))
    expect(invalidateLessons).not.toHaveBeenCalled()
    expect(wrapper.find('[aria-label="Preview button"]').exists()).toBe(true)
    expect(wrapper.find('[aria-label="Publish button"]').exists()).toBe(true)
    expect(wrapper.find('[aria-label="Lesson list button"]').exists()).toBe(true)
    const projectMenu = wrapper.get('[aria-label="Project menu"]')
    await projectMenu.trigger('click')
    const details = '[aria-label="Project page link"]'
    const openWindow = vi.spyOn(window, 'open').mockReturnValue(null)
    await vi.waitFor(() => expect(wrapper.find(details).exists()).toBe(true))
    expect(wrapper.get(details).text()).toBe('Open project page')
    await wrapper.get(details).trigger('click')
    expect(openWindow).toHaveBeenCalledWith('/project/alice/first-flight')
    await projectMenu.trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Change cover button"]').exists()).toBe(true))
    await wrapper.get('[aria-label="Change cover button"]').trigger('click')
    const modal = '[aria-label="Lesson cover modal"]'
    await vi.waitFor(() => expect(wrapper.get(modal).get('img').attributes('src')).toMatch(/^blob:/))
    const initialPreview = wrapper.get(modal).get('img').attributes('src')
    expect(cloud.selectFileWithUploadLimit).not.toHaveBeenCalled()
    await wrapper.get(modal).get('img').trigger('click')
    await vi.waitFor(() => {
      const preview = wrapper.get(modal).get('img').attributes('src')
      expect(preview).toMatch(/^blob:/)
      expect(preview).not.toBe(initialPreview)
    })
    expect(upload).not.toHaveBeenCalled()
    expect(updateProject).not.toHaveBeenCalled()
    await wrapper.get(modal).get('button[type="submit"]').trigger('click')
    await vi.waitFor(() =>
      expect(updateProject).toHaveBeenCalledWith(
        'alice',
        'first-flight',
        expect.objectContaining({
          thumbnail: updatedCover,
          expectedRevision: lesson.revision
        })
      )
    )
    expect(upload).toHaveBeenCalledOnce()
    expect(upload.mock.lastCall?.[0].name).toBe('new-cover.png')
    await wrapper.get('[aria-label="Project display name trigger"]').trigger('click')
    const input = wrapper.get('[aria-label="Project display name input"] input')
    await input.setValue('Learning to fly')
    await input.trigger('blur')
    await vi.waitFor(() =>
      expect(updateProject).toHaveBeenCalledWith(
        'alice',
        'first-flight',
        expect.objectContaining({
          displayName: 'Learning to fly',
          expectedRevision: lesson.revision + 1
        })
      )
    )
    expect(wrapper.get('nav').text()).toContain('Learning to fly')
    await vi.waitFor(() => expect(document.title).toBe('Learning to fly - Lesson editor - XBuilder'))
    expect(router.currentRoute.value.fullPath).toBe(path)
    expect(invalidateLessons).toHaveBeenCalledTimes(2)
  })

  it('publishes the author’s release notes and can make the lesson private again from the editor', async () => {
    await signIn()
    const lesson = {
      ...makeProject('lesson'),
      type: ProjectType.GuidedLesson,
      visibility: Visibility.Private,
      files: {
        'index.json': 'data:application/json,' + encodeURIComponent(JSON.stringify({ entrypoint: '/tutorials' })),
        'prompt.md': 'data:text/plain,Explore'
      }
    }
    vi.mocked(getProject).mockResolvedValue(lesson)
    vi.mocked(updateProject).mockImplementation(async (_owner, _name, params) => ({
      ...lesson,
      visibility: params.visibility ?? lesson.visibility,
      revision: params.visibility === Visibility.Public ? 19 : 21
    }))
    vi.mocked(createProjectRelease).mockResolvedValue({ id: 'release', projectRevision: 20 } as Awaited<
      ReturnType<typeof createProjectRelease>
    >)
    const editorPath = '/editor/alice/lesson?course='
    const { wrapper, router } = await mountPages(editorPath)
    const publish = '[aria-label="Publish button"]'
    const modal = '[aria-label="Lesson publish modal"]'
    const makePrivate = '[aria-label="Unpublish project button"]'
    await vi.waitFor(() => expect(wrapper.find(publish).exists()).toBe(true))
    const projectMenu = wrapper.get('[aria-label="Project menu"]')
    await projectMenu.trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Change cover button"]').exists()).toBe(true))
    expect(wrapper.find(makePrivate).exists()).toBe(false)
    await projectMenu.trigger('click')
    expect(getCourse).not.toHaveBeenCalled()
    await wrapper.get(publish).trigger('click')
    await vi.waitFor(() => expect(wrapper.get(modal).text()).toContain('make this lesson public'))
    const dialog = wrapper.get(modal)
    const description = dialog.get<HTMLTextAreaElement>('[aria-label="Release description input"] textarea')
    expect(description.element.value).toBe('🎉 First release!')

    await description.setValue('   ')
    await dialog.get(publish).trigger('click')
    await vi.waitFor(() => expect(dialog.text()).toContain('Enter a release description.'))
    expect(updateProject).not.toHaveBeenCalled()
    expect(createProjectRelease).not.toHaveBeenCalled()

    await description.setValue('Added a guided stage exercise')
    const editor = wrapper.getComponent(LessonEditorStateProvider).props('state')
    const flush = vi.spyOn(editor.editing, 'flushSaving').mockRejectedValueOnce(new Error('offline'))
    await dialog.get(publish).trigger('click')
    await vi.waitFor(() => expect(flush).toHaveBeenCalledOnce())
    await flushPromises()
    expect(updateProject).not.toHaveBeenCalled()
    expect(createProjectRelease).not.toHaveBeenCalled()
    expect(wrapper.find(modal).exists()).toBe(true)

    await dialog.get(publish).trigger('click')
    await vi.waitFor(() =>
      expect(createProjectRelease).toHaveBeenCalledWith(
        'alice',
        'lesson',
        expect.objectContaining({ description: 'Added a guided stage exercise', expectedProjectRevision: 19 }),
        expect.any(AbortSignal)
      )
    )
    expect(updateProject).toHaveBeenCalledWith(
      'alice',
      'lesson',
      expect.objectContaining({ visibility: Visibility.Public, expectedRevision: lesson.revision })
    )
    expect(vi.mocked(updateProject).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(createProjectRelease).mock.invocationCallOrder[0]
    )
    await vi.waitFor(() => expect(wrapper.find(modal).exists()).toBe(false))
    expect(router.currentRoute.value.fullPath).toBe(editorPath)

    const confirmation = () =>
      wrapper.findAll('[role="dialog"]').find((item) => item.text().includes('Unpublish project'))
    async function chooseMakePrivate() {
      await projectMenu.trigger('click')
      await vi.waitFor(() => expect(wrapper.find(makePrivate).exists()).toBe(true))
      await wrapper.get(makePrivate).trigger('click')
    }
    await chooseMakePrivate()
    await vi.waitFor(() => expect(confirmation()?.text()).toContain('Unpublishing will make this project private.'))
    await confirmation()!.get('[aria-label="Cancel button"]').trigger('click')
    await vi.waitFor(() => expect(confirmation()).toBeUndefined())
    expect(updateProject).toHaveBeenCalledTimes(1)
    await chooseMakePrivate()
    await vi.waitFor(() => expect(confirmation()).toBeDefined())
    await confirmation()!.get('[aria-label="Confirm button"]').trigger('click')
    await vi.waitFor(() =>
      expect(updateProject).toHaveBeenLastCalledWith('alice', 'lesson', {
        visibility: Visibility.Private,
        expectedRevision: 20
      })
    )
    await vi.waitFor(() => expect(confirmation()).toBeUndefined())
    await projectMenu.trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Change cover button"]').exists()).toBe(true))
    expect(wrapper.find(makePrivate).exists()).toBe(false)
    expect(createProjectRelease).toHaveBeenCalledOnce()
    expect(router.currentRoute.value.fullPath).toBe(editorPath)
  })

  it('opens Guided fields with the author’s publish action', async () => {
    await signIn()
    vi.mocked(getProject).mockResolvedValue({
      ...makeProject('lesson'),
      type: ProjectType.GuidedLesson,
      files: {
        'index.json': 'data:application/json,' + encodeURIComponent(JSON.stringify({ entrypoint: '/tutorials' })),
        'prompt.md': 'data:text/plain,Explore'
      }
    })
    const { wrapper } = await mountPages('/editor/alice/lesson')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Prompt for Copilot'))
    expect(wrapper.text()).toContain('Publish')
    expect(wrapper.findComponent(EditorHistoryButtons).exists()).toBe(false)
    const entrypoint = wrapper.get<HTMLInputElement>('[aria-label="Entrypoint input"] input')
    await entrypoint.setValue('')
    expect(wrapper.text()).toContain('Enter a starting path')
    for (const path of ['https://example.com', 'explore', '//example.com/lesson', '/\\example.com/lesson', '//[']) {
      await entrypoint.setValue(path)
      expect(wrapper.text()).toContain('Enter an XBuilder path starting with /')
    }
    for (const path of ['/', '/editor/curator/work/sprites/Lita/code?tab=1#intro']) {
      await entrypoint.setValue(path)
      expect(wrapper.text()).not.toContain('Enter an XBuilder path starting with /')
    }
  })

  it('undoes a Playground field edit from the standalone toolbar', async () => {
    await signIn()
    const config = { project: { type: 'spx', root: 'project' }, inEditorPath: '', copilotContext: '' }
    vi.mocked(getProject).mockResolvedValue({
      ...makeProject('lesson'),
      type: ProjectType.PlaygroundLesson,
      files: {
        'index.json': 'data:application/json,' + encodeURIComponent(JSON.stringify(config)),
        'main_lesson.gox': 'data:text/plain,onStart%20%3D%3E%20%7B%7D',
        'project/assets/index.json': 'data:application/json,%7B%7D'
      }
    })
    const { wrapper } = await mountPages('/editor/alice/lesson')
    await vi.waitFor(() => expect(wrapper.findComponent(EditorHistoryButtons).exists()).toBe(true))
    const path = wrapper.get<HTMLInputElement>('input[placeholder="/sprites/Lita/code"]')
    await path.setValue('/stage')
    const undo = wrapper.getComponent(EditorHistoryButtons).get('button')
    await vi.waitFor(() => expect(undo.element.disabled).toBe(false))
    await undo.trigger('click')
    await vi.waitFor(() => expect(path.element.value).toBe(''))
  })
  it('imports a legacy GBP, retaining the title and clearing missing optional metadata', async () => {
    await signIn()
    const project = {
      ...makeProject('game'),
      displayName: 'Original game',
      extraSettings: { source: ProjectExtraSettingsSource.Manual },
      files: { 'main.spx': 'data:text/plain,Original' }
    }
    vi.mocked(getProject).mockResolvedValue(project)
    vi.mocked(updateProject).mockImplementation(async (_owner, _name, changes) => ({
      ...project,
      ...changes,
      revision: project.revision + 1
    }))
    const archive = await xbpHelpers.save({
      metadata: { ...defaultProjectMetadata },
      files: {
        'assets/index.json': fromConfig('index.json', { fontPreferences: ['default'] }),
        'main.spx': fromText('main.spx', 'Imported')
      }
    })
    const selectFile = vi.spyOn(fileUtils, 'selectFile').mockResolvedValue(new File([archive], 'legacy.gbp'))
    const { wrapper } = await mountPages('/editor/alice/game')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Project menu"]').exists()).toBe(true))
    await wrapper.get('[aria-label="Project menu"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Import project button"]').exists()).toBe(true))
    await wrapper.get('[aria-label="Import project button"]').trigger('click')
    const replace = () =>
      wrapper.findAll('[aria-label="Confirm button"]').find((button) => button.text() === 'Replace draft')
    await vi.waitFor(() => expect(replace()).toBeDefined())
    expect(selectFile).toHaveBeenCalledWith({ accept: ['xbp', 'gbp'] })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    onTestFinished(() => {
      vi.useRealTimers()
    })
    await replace()!.trigger('click')
    const editor = wrapper.getComponent(GameEditorStateProvider)
    await vi.waitFor(() => expect(editor.props('state').editing.saving).not.toBeNull())
    await vi.advanceTimersByTimeAsync(autoSaveDelay)
    await vi.waitFor(() => expect(updateProject).toHaveBeenCalled(), { timeout: 4000 })
    expect(vi.mocked(updateProject).mock.lastCall?.[2]).toMatchObject({
      displayName: 'Original game',
      description: '',
      instructions: '',
      extraSettings: {},
      expectedRevision: project.revision
    })
    expect(wrapper.getComponent(GameEditorStateProvider).props('state').project.stage.code).toBe('Imported')
  })

  it.each([ProjectType.GuidedLesson, ProjectType.PlaygroundLesson] as const)(
    'replaces and downloads the current %s draft as a single XBP',
    async (type) => {
      await signIn()
      const guided = type === ProjectType.GuidedLesson
      const json = (value: unknown) => 'data:application/json,' + encodeURIComponent(JSON.stringify(value))
      const source: ProjectRecordData = {
        ...makeProject('lesson'),
        type,
        releaseCount: 3,
        files: guided
          ? {
              'index.json': json({ entrypoint: '/tutorials' }),
              'prompt.md': 'data:text/plain,Original'
            }
          : {
              'index.json': json({ project: { type: 'spx', root: 'game' }, inEditorPath: '', copilotContext: '' }),
              'main_lesson.gox': 'data:text/plain,onStart%20%3D%3E%20%7B%7D',
              'game/assets/index.json': json({ fontPreferences: ['default'] })
            }
      }
      vi.mocked(getProject).mockResolvedValue(source)
      vi.mocked(updateProject).mockImplementation(async (_owner, _name, changes) => ({
        ...source,
        ...changes,
        revision: 2
      }))
      const { wrapper, router } = await mountPages('/editor/alice/lesson')
      const field = guided ? '[aria-label="Prompt input"] textarea' : 'input[placeholder="/sprites/Lita/code"]'
      await vi.waitFor(() => expect(wrapper.find(field).exists()).toBe(true))
      await wrapper.get(field).setValue('/stage')
      await wrapper.get('[aria-label="Project menu"]').trigger('click')
      const exportButton = '[aria-label="Export project button"]'
      await vi.waitFor(() => expect(wrapper.find(exportButton).exists()).toBe(true))
      await wrapper.get(exportButton).trigger('click')
      await vi.waitFor(() => expect(saveAs).toHaveBeenCalledExactlyOnceWith(expect.any(File), 'lesson.xbp'))
      const [xbp] = vi.mocked(saveAs).mock.calls[0]
      const before = await xbpHelpers.load(xbp as File)
      expect(before.metadata.type).toBe(type)
      if (guided) expect(await toText(before.files['prompt.md']!)).toBe('/stage')
      else expect(await toConfig(before.files['index.json']!)).toMatchObject({ inEditorPath: '/stage' })

      const config = guided
        ? { entrypoint: '/tutorials' }
        : { project: { type: 'spx', root: 'exercise' }, inEditorPath: '/sprites/Lita/code', copilotContext: 'Flight' }
      const incomingFiles: Files = { 'index.json': fromConfig('index.json', config) }
      if (guided) incomingFiles['prompt.md'] = fromText('prompt.md', 'New lesson instructions')
      else {
        incomingFiles['main_lesson.gox'] = fromText('main_lesson.gox', 'showText "Take flight"')
        incomingFiles['exercise/assets/index.json'] = fromConfig('index.json', { fontPreferences: ['default'] })
        incomingFiles['exercise/main.spx'] = fromText('main.spx', 'println "Take flight"')
      }
      const incoming = await xbpHelpers.save({
        metadata: { ...defaultProjectMetadata, type, displayName: 'Flight school' },
        files: incomingFiles
      })
      vi.spyOn(fileUtils, 'selectFile').mockResolvedValue(incoming)
      await wrapper.get('[aria-label="Project menu"]').trigger('click')
      const importButton = '[aria-label="Import project button"]'
      await vi.waitFor(() => expect(wrapper.find(importButton).exists()).toBe(true))
      await wrapper.get(importButton).trigger('click')
      const replace = () =>
        wrapper.findAll('[aria-label="Confirm button"]').find((button) => button.text() === 'Replace draft')
      await vi.waitFor(() => expect(replace()).toBeDefined())
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      onTestFinished(() => {
        vi.useRealTimers()
      })
      await replace()!.trigger('click')
      await vi.waitFor(() => expect(wrapper.get('nav').text()).toContain('Flight school'))
      expect(router.currentRoute.value.fullPath).toBe('/editor/alice/lesson')
      await vi.advanceTimersByTimeAsync(autoSaveDelay)
      await vi.waitFor(() => expect(updateProject).toHaveBeenCalled(), { timeout: 3000 })
      expect(updateProject).toHaveBeenLastCalledWith(
        'alice',
        'lesson',
        expect.objectContaining({
          expectedRevision: source.revision,
          visibility: source.visibility,
          displayName: 'Flight school',
          files: expect.objectContaining(
            guided
              ? { 'prompt.md': expect.any(String) }
              : { 'main_lesson.gox': expect.any(String), 'exercise/main.spx': expect.any(String) }
          )
        })
      )
      expect(createProjectRelease).not.toHaveBeenCalled()
      expect(wrapper.get<HTMLInputElement | HTMLTextAreaElement>(field).element.value).toBe(
        guided ? 'New lesson instructions' : '/sprites/Lita/code'
      )
      if (!guided) {
        await wrapper.get('[aria-label="Undo button"]').trigger('click')
        await vi.waitFor(() => expect(wrapper.get<HTMLInputElement>(field).element.value).toBe('/stage'))
      }
    }
  )
})
