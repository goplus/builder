import saveAs from 'file-saver'
import * as fileUtils from '@/utils/file'
import { fromConfig, fromText, toConfig, toText, type Files } from '@/models/common/file'
import { xbpHelpers } from '@/models/common/xbp'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { makeProject, mountPages, setupPageTests, signIn } from '../test'
import * as courseSeriesStore from '@/stores/course-series'
import { getCourseSeries, listAllCourseSeriesCourses } from '@/apis/course-series'
import {
  getProject,
  ProjectExtraSettingsSource,
  ProjectType,
  updateProject,
  Visibility,
  type ProjectData
} from '@/apis/project'
import * as cloud from '@/models/common/cloud'
import { localHelpers } from '@/models/common/local'
import { createProjectRelease } from '@/apis/project-release'
import { getSignedInUser } from '@/apis/user'
import EditorHistoryButtons from '@/components/editor/common/navbar/EditorHistoryButtons.vue'
import EditorContextProvider from '@/components/editor/game/EditorContextProvider.vue'

vi.mock('file-saver', () => ({ default: vi.fn() }))

describe('editor project selection', () => {
  setupPageTests()

  beforeAll(async () => {
    // Load the editor modules before timing assertions about the mounted routes.
    await Promise.all([
      import('@/components/editor/game/GameEditor.vue'),
      import('@/components/editor/guided-course/GuidedCourseEditor.vue'),
      import('@/components/editor/playground-course/PlaygroundCourseEditor.vue')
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
    await vi.waitFor(() => expect(wrapper.getComponent(EditorContextProvider).props('project').stage.code).toBe(code), {
      timeout: 6000
    })
    const { project, state } = wrapper.getComponent(EditorContextProvider).props()
    expect(project.revision).toBe(owner === 'alice' ? sample.revision : undefined)
    expect(state.editing.conflict != null).toBe(owner !== 'alice')
  })

  it('restores and saves the local draft for the course being opened', async () => {
    await signIn()
    const course = {
      ...makeProject('lesson'),
      type: ProjectType.GuidedCourse,
      files: {
        'index.json': 'data:application/json,%7B%22entrypoint%22%3A%22%2F%22%7D',
        'prompt.md': 'data:text/plain,Cloud'
      }
    }
    vi.mocked(getProject).mockResolvedValue(course)
    vi.mocked(localHelpers.load).mockResolvedValue({
      ...(await cloud.cloudHelpers.load(course.owner, course.name)),
      files: {
        'index.json': fromConfig('index.json', { entrypoint: '/' }),
        'prompt.md': fromText('prompt.md', 'Restored draft')
      }
    })
    vi.mocked(updateProject).mockImplementation(async (_owner, _name, changes) => ({
      ...course,
      ...changes,
      revision: course.revision + 1
    }))

    const { wrapper } = await mountPages('/editor/alice/lesson')
    await vi.waitFor(() =>
      expect(wrapper.get<HTMLTextAreaElement>('[aria-label="Prompt input"] textarea').element.value).toBe(
        'Restored draft'
      )
    )
    expect(localHelpers.load).toHaveBeenCalledWith(`XBUILDER_COURSE_DRAFT/${course.id}`, expect.any(AbortSignal))
    await vi.waitFor(() => expect(updateProject).toHaveBeenCalledOnce(), { timeout: 4000 })
    expect(vi.mocked(updateProject).mock.lastCall?.[2].files?.['prompt.md']).toContain('Restored')
  })

  it('lets a non-owner edit the released Guided course temporarily', async () => {
    await signIn({ canManageCourses: true })
    const course = {
      ...makeProject('lesson'),
      owner: 'bob',
      type: ProjectType.GuidedCourse,
      visibility: Visibility.Public,
      files: {
        'index.json': 'data:application/json,%7B%22entrypoint%22%3A%22%2F%22%7D',
        'prompt.md': 'data:text/plain,Unreleased'
      }
    }
    vi.mocked(getProject).mockResolvedValue({
      ...course,
      latestRelease: {
        id: 'release',
        name: '1.0.0',
        projectFullName: 'bob/lesson',
        createdAt: course.createdAt,
        updatedAt: course.updatedAt,
        description: '',
        thumbnail: '',
        remixCount: 0,
        files: { ...course.files, 'prompt.md': 'data:text/plain,Released' }
      }
    })
    const { wrapper, router } = await mountPages('/editor/bob/lesson')
    const promptSelector = '[aria-label="Prompt input"] textarea'
    await vi.waitFor(() => expect(wrapper.get<HTMLTextAreaElement>(promptSelector).element.value).toBe('Released'))
    expect(localHelpers.load).not.toHaveBeenCalled()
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

  it('lets a signed-out visitor open a public Playground course editor', async () => {
    const course = {
      ...makeProject('lesson'),
      owner: 'bob',
      type: ProjectType.PlaygroundCourse,
      visibility: Visibility.Public,
      files: {
        'index.json':
          'data:application/json,' +
          encodeURIComponent(
            JSON.stringify({ project: { type: 'spx', root: 'project' }, inEditorPath: '', copilotContext: '' })
          ),
        'main_course.gox': 'data:text/plain,onStart%20%3D%3E%20%7B%7D',
        'project/assets/index.json': 'data:application/json,%7B%7D'
      }
    }
    vi.mocked(getProject).mockResolvedValue(course)
    const { wrapper } = await mountPages('/editor/bob/lesson')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Preview button"]').exists()).toBe(true))
    expect(wrapper.find('[aria-label="Publish button"]').exists()).toBe(false)
    expect(localHelpers.load).not.toHaveBeenCalled()
    expect(updateProject).not.toHaveBeenCalled()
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

  it.each([
    [ProjectType.GuidedCourse, '/editor/alice/first-flight'],
    [ProjectType.PlaygroundCourse, '/editor/alice/first-flight?series=space']
  ] as const)('opens details, changes the cover and edits the title inline from the %s navbar', async (type, path) => {
    await signIn()
    const invalidateCourses = vi.fn()
    vi.spyOn(courseSeriesStore, 'useCourseChangesInSeries').mockReturnValue({ invalidateCourses })
    const initialCover = 'data:image/png;base64,AQ=='
    const updatedCover = 'kodo://test/new-cover.png'
    const coverPreview = 'data:image/png;base64,Ag=='
    const course: ProjectData = {
      ...makeProject('first-flight'),
      displayName: 'First flight',
      type,
      thumbnail: initialCover,
      files:
        type === ProjectType.GuidedCourse
          ? {
              'index.json': 'data:application/json,' + encodeURIComponent(JSON.stringify({ entrypoint: '/tutorials' })),
              'prompt.md': 'data:text/plain,Explore'
            }
          : {
              'index.json':
                'data:application/json,' +
                encodeURIComponent(
                  JSON.stringify({
                    project: { type: 'spx', root: 'project' },
                    inEditorPath: '',
                    copilotContext: ''
                  })
                ),
              'main_course.gox': 'data:text/plain,onStart%20%3D%3E%20%7B%7D',
              'project/assets/index.json': 'data:application/json,%7B%7D'
            }
    }
    vi.mocked(getProject).mockResolvedValue(course)
    if (type === ProjectType.PlaygroundCourse) {
      vi.mocked(listAllCourseSeriesCourses).mockResolvedValue([course])
      vi.mocked(getCourseSeries).mockResolvedValue({
        ...course,
        id: 'space',
        kind: 'playground',
        title: 'Space adventures',
        order: 0,
        units: [],
        courses: [course.owner + '/' + course.name]
      })
    }
    let revision = course.revision
    vi.mocked(updateProject).mockImplementation(async (_owner, _name, changes) => ({
      ...course,
      ...changes,
      revision: ++revision
    }))
    vi.spyOn(cloud, 'selectFileWithUploadLimit').mockResolvedValue(new File(['cover'], 'new-cover.png'))
    vi.spyOn(cloud, 'saveFile').mockResolvedValue(updatedCover)
    vi.spyOn(cloud.cloudHelpers, 'universalUrlToWebUrl').mockImplementation(async (url) =>
      url === updatedCover ? coverPreview : url
    )

    const { wrapper, router } = await mountPages(path.replace('/alice/first-flight', '/ALICE/FIRST-FLIGHT') + '#editor')
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe(path + '#editor'))
    await vi.waitFor(() => expect(wrapper.get('nav').text()).toContain('First flight'))
    expect(invalidateCourses).not.toHaveBeenCalled()
    expect(wrapper.find('[aria-label="Preview button"]').exists()).toBe(type === ProjectType.PlaygroundCourse)
    expect(wrapper.find('[aria-label="Publish button"]').exists()).toBe(true)
    expect(wrapper.find('[aria-label="Course list button"]').exists()).toBe(type === ProjectType.PlaygroundCourse)
    const projectMenu = wrapper.get('[aria-label="Project menu"]')
    await projectMenu.trigger('click')
    const details = '[aria-label="Course details link"]'
    const openWindow = vi.spyOn(window, 'open').mockReturnValue(null)
    await vi.waitFor(() => expect(wrapper.find(details).exists()).toBe(true))
    await wrapper.get(details).trigger('click')
    expect(openWindow).toHaveBeenCalledWith('/project/alice/first-flight')
    await projectMenu.trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Change cover button"]').exists()).toBe(true))
    await wrapper.get('[aria-label="Change cover button"]').trigger('click')
    const modal = '[aria-label="Course cover modal"]'
    await vi.waitFor(() => expect(wrapper.get(modal).get('img').attributes('src')).toMatch(/^blob:/))
    const initialPreview = wrapper.get(modal).get('img').attributes('src')
    expect(cloud.selectFileWithUploadLimit).not.toHaveBeenCalled()
    await wrapper.get(modal).get('button[type="button"].relative').trigger('click')
    await vi.waitFor(() => {
      const preview = wrapper.get(modal).get('img').attributes('src')
      expect(preview).toMatch(/^blob:/)
      expect(preview).not.toBe(initialPreview)
    })
    expect(updateProject).not.toHaveBeenCalled()
    await wrapper.get(modal).get('button[type="submit"]').trigger('click')
    await vi.waitFor(() =>
      expect(updateProject).toHaveBeenCalledWith('alice', 'first-flight', {
        thumbnail: updatedCover,
        expectedRevision: course.revision
      })
    )
    await wrapper.get('[aria-label="Project display name trigger"]').trigger('click')
    const input = wrapper.get('[aria-label="Project display name input"] input')
    await input.setValue('Learning to fly')
    await input.trigger('blur')
    await vi.waitFor(() =>
      expect(updateProject).toHaveBeenCalledWith('alice', 'first-flight', {
        displayName: 'Learning to fly',
        expectedRevision: course.revision + 1
      })
    )
    expect(wrapper.get('nav').text()).toContain('Learning to fly')
    await vi.waitFor(() => expect(document.title).toBe('Learning to fly - Course editor - XBuilder'))
    expect(router.currentRoute.value.fullPath).toBe(path + '#editor')
    expect(invalidateCourses).toHaveBeenCalledTimes(2)
  })

  it('publishes the author’s release notes and can make the course private again from the editor', async () => {
    await signIn()
    const course = {
      ...makeProject('lesson'),
      type: ProjectType.GuidedCourse,
      visibility: Visibility.Private,
      files: {
        'index.json': 'data:application/json,' + encodeURIComponent(JSON.stringify({ entrypoint: '/tutorials' })),
        'prompt.md': 'data:text/plain,Explore'
      }
    }
    vi.mocked(getProject).mockResolvedValue(course)
    vi.mocked(updateProject).mockImplementation(async (_owner, _name, params) => ({
      ...course,
      visibility: params.visibility ?? course.visibility,
      revision: params.visibility === Visibility.Public ? 19 : 21
    }))
    vi.mocked(createProjectRelease).mockResolvedValue({ id: 'release', projectRevision: 20 } as Awaited<
      ReturnType<typeof createProjectRelease>
    >)
    const editorPath = '/editor/alice/lesson?series='
    const { wrapper, router } = await mountPages(editorPath)
    const publish = '[aria-label="Publish button"]'
    const modal = '[aria-label="Course publish modal"]'
    const makePrivate = '[aria-label="Make private button"]'
    await vi.waitFor(() => expect(wrapper.find(publish).exists()).toBe(true))
    const projectMenu = wrapper.get('[aria-label="Project menu"]')
    await projectMenu.trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Change cover button"]').exists()).toBe(true))
    expect(wrapper.find(makePrivate).exists()).toBe(false)
    await projectMenu.trigger('click')
    expect(getCourseSeries).not.toHaveBeenCalled()
    await wrapper.get(publish).trigger('click')
    await vi.waitFor(() => expect(wrapper.get(modal).text()).toContain('make this private course public'))
    const dialog = wrapper.get(modal)
    const description = dialog.get<HTMLTextAreaElement>('[aria-label="Release description input"] textarea')
    expect(description.element.value).toBe('🎉 First release!')

    await description.setValue('   ')
    await dialog.get(publish).trigger('click')
    await vi.waitFor(() => expect(dialog.text()).toContain('Enter a release description.'))
    expect(updateProject).not.toHaveBeenCalled()
    expect(createProjectRelease).not.toHaveBeenCalled()

    await description.setValue('Added a guided stage exercise')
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
      expect.objectContaining({ visibility: Visibility.Public, expectedRevision: course.revision })
    )
    expect(vi.mocked(updateProject).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(createProjectRelease).mock.invocationCallOrder[0]
    )
    await vi.waitFor(() => expect(wrapper.find(modal).exists()).toBe(false))
    expect(router.currentRoute.value.fullPath).toBe(editorPath)

    const confirmation = () =>
      wrapper.findAll('[role="dialog"]').find((item) => item.text().includes('Make course private?'))
    async function chooseMakePrivate() {
      await projectMenu.trigger('click')
      await vi.waitFor(() => expect(wrapper.find(makePrivate).exists()).toBe(true))
      await wrapper.get(makePrivate).trigger('click')
    }
    await chooseMakePrivate()
    await vi.waitFor(() =>
      expect(confirmation()?.text()).toContain(
        'Only you will be able to see this course in a series or open its learning link.'
      )
    )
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
      type: ProjectType.GuidedCourse,
      files: {
        'index.json': 'data:application/json,' + encodeURIComponent(JSON.stringify({ entrypoint: '/tutorials' })),
        'prompt.md': 'data:text/plain,Explore'
      }
    })
    const { wrapper } = await mountPages('/editor/alice/lesson')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Prompt for Copilot'))
    expect(wrapper.text()).toContain('Publish')
    expect(wrapper.findComponent(EditorHistoryButtons).exists()).toBe(false)
  })

  it('undoes a Playground field edit from the standalone toolbar', async () => {
    await signIn()
    const config = { project: { type: 'spx', root: 'project' }, inEditorPath: '', copilotContext: '' }
    vi.mocked(getProject).mockResolvedValue({
      ...makeProject('lesson'),
      type: ProjectType.PlaygroundCourse,
      files: {
        'index.json': 'data:application/json,' + encodeURIComponent(JSON.stringify(config)),
        'main_course.gox': 'data:text/plain,onStart%20%3D%3E%20%7B%7D',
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
  it.each([ProjectType.GuidedCourse, ProjectType.PlaygroundCourse] as const)(
    'replaces and downloads the current %s draft as a single XBP',
    async (type) => {
      await signIn()
      const guided = type === ProjectType.GuidedCourse
      const json = (value: unknown) => 'data:application/json,' + encodeURIComponent(JSON.stringify(value))
      const source: ProjectData = {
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
              'main_course.gox': 'data:text/plain,onStart%20%3D%3E%20%7B%7D',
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
      async function download() {
        await wrapper.get('[aria-label="Project menu"]').trigger('click')
        const button = '[aria-label="Export course button"]'
        await vi.waitFor(() => expect(wrapper.find(button).exists()).toBe(true))
        await wrapper.get(button).trigger('click')
        await vi.waitFor(() => expect(saveAs).toHaveBeenCalledExactlyOnceWith(expect.any(File), 'lesson.xbp'))
        const [xbp] = vi.mocked(saveAs).mock.calls[0]
        vi.mocked(saveAs).mockClear()
        return xbpHelpers.load(xbp as File)
      }
      const before = await download()
      expect(before.metadata.type).toBe(type)
      if (guided) expect(await toText(before.files['prompt.md']!)).toBe('/stage')
      else expect(await toConfig(before.files['index.json']!)).toMatchObject({ inEditorPath: '/stage' })

      const config = guided
        ? { entrypoint: '/tutorials' }
        : { project: { type: 'spx', root: 'exercise' }, inEditorPath: '/sprites/Lita/code', copilotContext: 'Flight' }
      const incomingFiles: Files = { 'index.json': fromConfig('index.json', config) }
      if (guided) incomingFiles['prompt.md'] = fromText('prompt.md', 'New lesson instructions')
      else {
        incomingFiles['main_course.gox'] = fromText('main_course.gox', 'showText "Take flight"')
        incomingFiles['exercise/assets/index.json'] = fromConfig('index.json', { fontPreferences: ['default'] })
        incomingFiles['exercise/main.spx'] = fromText('main.spx', 'println "Take flight"')
      }
      const cover = cloud.createFileWithUniversalUrl('data:image/png;base64,iVBORw0KGgo=', 'cover.png')
      const coverUrl = 'kodo://test/imported-cover.png'
      const metadata = {
        type,
        name: 'elsewhere',
        displayName: 'Flight school',
        thumbnail: cover,
        description: 'A new lesson',
        instructions: 'Take flight',
        extraSettings: { source: ProjectExtraSettingsSource.Manual },
        aiDescription: 'flight',
        aiDescriptionHash: 'abcd'
      }
      const incoming = await xbpHelpers.save({ metadata, files: incomingFiles })
      vi.spyOn(fileUtils, 'selectFile').mockResolvedValue(incoming)
      const saveProject = cloud.cloudHelpers.save.bind(cloud.cloudHelpers)
      vi.spyOn(cloud.cloudHelpers, 'save').mockImplementationOnce(async (serialized, signal) => {
        expect(await serialized.metadata.thumbnail?.arrayBuffer()).toEqual(await cover.arrayBuffer())
        serialized.metadata.thumbnail!.meta.universalUrl = coverUrl
        return saveProject(serialized, signal)
      })
      await wrapper.get('[aria-label="Project menu"]').trigger('click')
      const importButton = '[aria-label="Import course button"]'
      await vi.waitFor(() => expect(wrapper.find(importButton).exists()).toBe(true))
      await wrapper.get(importButton).trigger('click')
      const replace = () =>
        wrapper.findAll('[aria-label="Confirm button"]').find((button) => button.text() === 'Replace draft')
      await vi.waitFor(() => expect(replace()).toBeDefined())
      await replace()!.trigger('click')
      await vi.waitFor(() => expect(wrapper.get('nav').text()).toContain('Flight school'))
      expect(router.currentRoute.value.fullPath).toBe('/editor/alice/lesson')
      await vi.waitFor(() => expect(updateProject).toHaveBeenCalled(), { timeout: 3000 })
      expect(vi.mocked(updateProject).mock.lastCall?.slice(0, 3)).toEqual([
        'alice',
        'lesson',
        {
          expectedRevision: source.revision,
          visibility: source.visibility,
          displayName: 'Flight school',
          description: metadata.description,
          instructions: metadata.instructions,
          extraSettings: metadata.extraSettings,
          thumbnail: coverUrl,
          files: expect.objectContaining({
            'index.json': expect.any(String),
            'builder-ai-description.md': expect.any(String)
          })
        }
      ])
      expect(createProjectRelease).not.toHaveBeenCalled()
      expect(wrapper.get<HTMLInputElement | HTMLTextAreaElement>(field).element.value).toBe(
        guided ? 'New lesson instructions' : '/sprites/Lita/code'
      )
      if (!guided) expect(wrapper.get<HTMLButtonElement>('[aria-label="Undo button"]').element.disabled).toBe(true)
      const imported = await download()
      expect(imported.metadata).toMatchObject({
        type,
        displayName: metadata.displayName,
        description: metadata.description,
        instructions: metadata.instructions,
        extraSettings: metadata.extraSettings,
        aiDescription: metadata.aiDescription,
        aiDescriptionHash: metadata.aiDescriptionHash
      })
      expect(await imported.metadata.thumbnail?.arrayBuffer()).toEqual(await cover.arrayBuffer())
      expect(await toConfig(imported.files['index.json']!)).toEqual(config)
      if (guided) expect(await toText(imported.files['prompt.md']!)).toBe('New lesson instructions')
      else {
        expect(await toText(imported.files['main_course.gox']!)).toBe('showText "Take flight"')
        expect(await toText(imported.files['exercise/main.spx']!)).toBe('println "Take flight"')
      }
    }
  )
})
