import { mount } from '@vue/test-utils'
import { effectScope, nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readVideoDimensions } from '@/utils/video'
import type { LocaleMessage } from '@/utils/i18n'
import { ApiException, ApiExceptionCode } from '@/apis/common/exception'
import { ProjectType, Visibility, updateProject, type ProjectData } from '@/apis/project'
import { createProjectRelease } from '@/apis/project-release'
import * as cloud from '@/models/common/cloud'
import { fromConfig, fromText, toConfig } from '@/models/common/file'
import { xbpHelpers } from '@/models/common/xbp'
import { GuidedCourseProject } from '@/models/guided-course/project'
import { PlaygroundCourseProject } from '@/models/playground-course/project'
import { Editing, SavingState } from '@/components/editor/common/editing'
import { History } from '@/components/editor/common/history'
import { useUnpublishProject } from '@/components/project/common'
import EditorProjectDisplayName from '../navbar/EditorProjectDisplayName.vue'
import { replaceProjectFromXbp } from '../navbar/NavbarImportProjectItem.vue'
import { publishCourse, updateCourseThumbnail } from './CourseEditorNavbar.vue'
import { createStarterCourseFiles } from '../../playground-course/starter'

vi.mock('@/models/common/hash', async (original) => ({
  ...(await original<typeof import('@/models/common/hash')>()),
  hashFileCollection: async () => 'hash'
}))
vi.mock('@/apis/project', async (original) => ({
  ...(await original<typeof import('@/apis/project')>()),
  updateProject: vi.fn()
}))
vi.mock('@/apis/project-release', () => ({ createProjectRelease: vi.fn() }))
vi.mock('@/models/project', () => ({ generateReleaseName: () => 'v1.0.0' }))
vi.mock('@/utils/video', () => ({ readVideoDimensions: vi.fn() }))
vi.mock('@/utils/i18n', async (original) => ({
  ...(await original<typeof import('@/utils/i18n')>()),
  useI18n: () => ({ t: (message: LocaleMessage) => message.en })
}))
vi.mock('@/stores/user', async (original) => ({
  ...(await original<typeof import('@/stores/user')>()),
  useSignedIn: () => ({ username: 'alice' }),
  useUser: () => ({ data: { value: null } })
}))
vi.mock('@/components/ui', async (original) => ({
  ...(await original<typeof import('@/components/ui')>()),
  useMessage: () => ({ error: vi.fn() }),
  useConfirmDialog:
    () =>
    async ({ confirmHandler }: { confirmHandler: () => Promise<void> }) =>
      confirmHandler()
}))

describe('course draft persistence', () => {
  const unpublishProject = useUnpublishProject()
  beforeEach(() => {
    vi.mocked(createProjectRelease, { partial: true }).mockImplementation(async (_owner, _name, params) => ({
      projectRevision: params.expectedProjectRevision + 1
    }))
  })
  afterEach(() => vi.resetAllMocks())

  function openDraft(project: GuidedCourseProject | PlaygroundCourseProject, scope: ReturnType<typeof effectScope>) {
    return scope.run(() => {
      const editing = new Editing(
        project,
        cloud.cloudHelpers,
        { load: async () => null, save: async () => {}, clear: async () => {} },
        () => true,
        { username: 'alice' },
        { confirmOpenTargetWithAnotherInCache: vi.fn(), confirmDiscardStaleCache: vi.fn(), openProject: vi.fn() }
      )
      editing.disposeOnSignal(project.getSignal())
      editing.startEditing()
      return editing
    })!
  }

  function setup(visibility: Visibility) {
    const project = new GuidedCourseProject()
    project.setEntrypoint('/tutorials')
    project.setMetadata({
      owner: 'alice',
      name: 'lesson',
      id: 'lesson-id',
      displayName: 'Lesson',
      revision: 1,
      releaseCount: 0,
      visibility
    })
    const scope = effectScope()
    const editing = openDraft(project, scope)
    return {
      project,
      editing,
      dispose: () => {
        scope.stop()
        project.dispose()
      }
    }
  }

  it('automatically retries a failed save and stops retrying when the editor closes', async () => {
    vi.useFakeTimers()
    const { project, editing, dispose } = setup(Visibility.Private)
    try {
      vi.mocked(updateProject)
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValueOnce({
          owner: 'alice',
          name: 'lesson',
          visibility: Visibility.Private,
          revision: 2
        } as ProjectData)
      project.setPrompt('New instructions')
      await nextTick()
      await vi.advanceTimersByTimeAsync(1500)
      expect(editing.saving?.state).toBe(SavingState.Failed)
      await vi.advanceTimersByTimeAsync(5000)
      expect(updateProject).toHaveBeenCalledTimes(2)
      expect(editing.dirty).toBe(false)

      vi.mocked(updateProject).mockRejectedValueOnce(new Error('offline'))
      project.setPrompt('More instructions')
      await nextTick()
      await vi.advanceTimersByTimeAsync(1500)
      expect(editing.saving?.state).toBe(SavingState.Failed)
      dispose()
      await vi.advanceTimersByTimeAsync(5000)
      expect(updateProject).toHaveBeenCalledTimes(3)
    } finally {
      if (!project.isDisposed) dispose()
      vi.useRealTimers()
    }
  })

  it.each([
    { result: 'available', dimensions: { width: 640, height: 360 } },
    { result: 'unavailable', dimensions: null }
  ])('autosaves an existing Playground video when its dimensions are $result', async ({ dimensions }) => {
    const project = new PlaygroundCourseProject()
    const scope = effectScope()
    const manifestPath = 'assets/videos/intro/index.json'
    const manifest = { path: 'video.mp4', builder_id: 'intro' }
    const save = vi.spyOn(cloud.cloudHelpers, 'save').mockImplementation(async (serialized) => ({
      ...serialized,
      metadata: { ...serialized.metadata, revision: 2 } as Awaited<
        ReturnType<typeof cloud.cloudHelpers.save>
      >['metadata']
    }))
    try {
      await project.loadFiles({
        ...createStarterCourseFiles({ 'assets/index.json': fromConfig('index.json', {}) }),
        [manifestPath]: fromConfig('index.json', manifest),
        'assets/videos/intro/video.mp4': fromText('video.mp4', 'video')
      })
      project.setMetadata({ owner: 'alice', name: 'lesson', id: 'lesson-id', displayName: 'Lesson', revision: 1 })
      openDraft(project, scope)
      if (dimensions) vi.mocked(readVideoDimensions).mockResolvedValue(dimensions)
      else vi.mocked(readVideoDimensions).mockRejectedValue(new Error('Video metadata unavailable'))

      vi.useFakeTimers()
      project.setCourseCode('onStart => { showVideo "intro" }')
      await nextTick()
      await vi.advanceTimersByTimeAsync(1500)

      await vi.advanceTimersByTimeAsync(1500)
      expect(readVideoDimensions).toHaveBeenCalled()
      expect(save).toHaveBeenCalledOnce()
      expect(await toConfig(save.mock.calls[0][0].files[manifestPath]!)).toEqual({ ...manifest, ...dimensions })
    } finally {
      save.mockRestore()
      scope.stop()
      project.dispose()
      vi.useRealTimers()
    }
  })

  it('saves and publishes a Guided draft with an empty entrypoint', async () => {
    const { project, editing, dispose } = setup(Visibility.Private)
    try {
      project.setEntrypoint('')
      vi.mocked(updateProject).mockResolvedValue({
        owner: 'alice',
        name: 'lesson',
        visibility: Visibility.Private,
        revision: 2
      } as ProjectData)
      await nextTick()
      await editing.flushSaving()
      expect(editing.dirty).toBe(false)
      expect(updateProject).toHaveBeenCalledOnce()
      vi.mocked(updateProject).mockResolvedValueOnce({ visibility: Visibility.Public, revision: 3 } as ProjectData)
      await publishCourse(project, editing, 'New instructions')
      expect(createProjectRelease).toHaveBeenCalledWith(
        'alice',
        'lesson',
        expect.objectContaining({ expectedProjectRevision: 3 }),
        expect.any(AbortSignal)
      )
    } finally {
      dispose()
    }
  })

  it('publishes the edited snapshot even when an older autosave is in flight', async () => {
    const { project, editing, dispose } = setup(Visibility.Public)
    try {
      let finishAutosave!: (value: ProjectData) => void
      vi.mocked(updateProject)
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              finishAutosave = resolve
            })
        )
        .mockResolvedValueOnce({
          owner: 'alice',
          name: 'lesson',
          visibility: Visibility.Public,
          revision: 3
        } as ProjectData)
      project.setPrompt('draft A')
      await nextTick()
      const saving = editing.flushSaving()
      await vi.waitFor(() => expect(updateProject).toHaveBeenCalledOnce())
      project.setPrompt('draft B')
      const publishing = publishCourse(project, editing, 'Explain the landing step')
      expect(createProjectRelease).not.toHaveBeenCalled()
      finishAutosave({ owner: 'alice', name: 'lesson', visibility: Visibility.Public, revision: 2 } as ProjectData)
      await Promise.all([saving, publishing])
      expect(updateProject).toHaveBeenCalledTimes(2)
      const inputs = vi.mocked(updateProject).mock.calls.map(([, , params]) => params.files!['prompt.md'])
      expect(inputs[0]).not.toEqual(inputs[1])
      expect(createProjectRelease).toHaveBeenCalledWith(
        'alice',
        'lesson',
        expect.objectContaining({ expectedProjectRevision: 3, description: 'Explain the landing step' }),
        expect.any(AbortSignal)
      )
      expect(editing.dirty).toBe(false)
    } finally {
      dispose()
    }
  })

  it('retains a failed draft and only creates a release after saving it publicly', async () => {
    const { project, editing, dispose } = setup(Visibility.Private)
    try {
      project.setPrompt('unpublished draft')
      vi.mocked(updateProject).mockRejectedValueOnce(new Error('offline'))
      await expect(publishCourse(project, editing, 'New instructions')).rejects.toThrow('offline')
      expect(createProjectRelease).not.toHaveBeenCalled()
      expect(editing.dirty).toBe(true)
      expect(editing.saving?.state).toBe(SavingState.Failed)
      vi.mocked(updateProject).mockResolvedValueOnce({
        owner: 'alice',
        name: 'lesson',
        visibility: Visibility.Private,
        revision: 2
      } as ProjectData)
      vi.mocked(updateProject).mockResolvedValueOnce({ visibility: Visibility.Public, revision: 3 } as ProjectData)
      await publishCourse(project, editing, 'New instructions')
      expect(updateProject).toHaveBeenLastCalledWith(
        'alice',
        'lesson',
        expect.objectContaining({ visibility: Visibility.Public })
      )
      expect(createProjectRelease).toHaveBeenCalledWith(
        'alice',
        'lesson',
        expect.objectContaining({ expectedProjectRevision: 3 }),
        expect.any(AbortSignal)
      )
      expect(editing.dirty).toBe(false)
    } finally {
      dispose()
    }
  })

  it('updates the course thumbnail after success and leaves unsaved files alone', async () => {
    const { project, editing, dispose } = setup(Visibility.Private)
    try {
      const oldUrl = 'kodo://bucket/old.png'
      const newUrl = 'kodo://bucket/new.webp'
      project.setMetadata({ displayName: 'Lesson', thumbnail: cloud.createFileWithUniversalUrl(oldUrl) })
      const oldThumbnail = project.metadata.thumbnail
      project.setPrompt('Unfinished edits')
      const editedFiles = project.exportFiles()
      await updateCourseThumbnail(project, editing, oldUrl)
      expect(updateProject).not.toHaveBeenCalled()
      vi.mocked(updateProject).mockRejectedValueOnce(new Error('offline'))
      await expect(updateCourseThumbnail(project, editing, newUrl)).rejects.toThrow('offline')
      expect(project.metadata.thumbnail).toBe(oldThumbnail)
      expect(project.metadata.revision).toBe(1)
      const saved = {
        owner: 'alice',
        name: 'lesson',
        visibility: Visibility.Private,
        releaseCount: 0,
        revision: 2,
        thumbnail: newUrl
      } as ProjectData
      vi.mocked(updateProject).mockResolvedValueOnce(saved)
      await updateCourseThumbnail(project, editing, newUrl)
      expect(vi.mocked(updateProject).mock.lastCall?.[2]).toEqual({ thumbnail: newUrl, expectedRevision: 1 })
      expect(project.metadata.thumbnail?.meta.universalUrl).toBe(newUrl)
      expect(project.metadata.thumbnail?.type).toBe('image/webp')
      expect(project.metadata.displayName).toBe('Lesson')
      expect(project.metadata.revision).toBe(2)
      expect(editing.dirty).toBe(true)
      expect(project.exportFiles()).toBe(editedFiles)
      vi.mocked(updateProject).mockResolvedValueOnce({ ...saved, thumbnail: '', revision: 3 })
      await updateCourseThumbnail(project, editing, '')
      expect(project.metadata.thumbnail).toBeNull()
    } finally {
      dispose()
    }
  })

  it('saves a title after an in-flight file save and publishes the resulting revision', async () => {
    const { project, editing, dispose } = setup(Visibility.Public)
    const title = mount(EditorProjectDisplayName, {
      props: { project, projectEditing: editing },
      global: { directives: { radar: {} } }
    })
    try {
      const saved = {
        owner: 'alice',
        name: 'lesson',
        visibility: Visibility.Public,
        releaseCount: 0,
        revision: 2
      } as ProjectData
      let finishSave!: (value: ProjectData) => void
      vi.mocked(updateProject)
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              finishSave = resolve
            })
        )
        .mockResolvedValueOnce({ ...saved, displayName: 'Landing', revision: 3 })
      project.setPrompt('Ready to land')
      await nextTick()
      const saving = editing.flushSaving()
      await vi.waitFor(() => expect(updateProject).toHaveBeenCalledOnce())
      await title.get('[role="button"]').trigger('click')
      await title.get('input').setValue('Landing')
      await title.get('form').trigger('submit')
      const publishing = publishCourse(project, editing, 'Updated lesson')
      expect(updateProject).toHaveBeenCalledOnce()
      expect(createProjectRelease).not.toHaveBeenCalled()
      finishSave(saved)
      await Promise.all([saving, publishing])
      expect(updateProject).toHaveBeenCalledTimes(2)
      expect(vi.mocked(updateProject).mock.lastCall?.[2]).toEqual({ displayName: 'Landing', expectedRevision: 2 })
      expect(project.metadata.displayName).toBe('Landing')
      expect(title.text()).toContain('Landing')
      expect(createProjectRelease).toHaveBeenCalledWith(
        'alice',
        'lesson',
        expect.objectContaining({ expectedProjectRevision: 3 }),
        expect.any(AbortSignal)
      )
      expect(editing.dirty).toBe(false)
    } finally {
      title.unmount()
      dispose()
    }
  })

  it('saves pending edits before making the project private and retries a failed visibility change', async () => {
    const { project, editing, dispose } = setup(Visibility.Public)
    try {
      project.setPrompt('Work in progress')
      vi.mocked(updateProject)
        .mockResolvedValueOnce({ visibility: Visibility.Public, revision: 2 } as ProjectData)
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValueOnce({ visibility: Visibility.Private, revision: 3, releaseCount: 4 } as ProjectData)

      await expect(unpublishProject(project, editing)).rejects.toThrow('offline')
      expect(vi.mocked(updateProject).mock.calls[0]?.[2]).toMatchObject({
        files: expect.any(Object),
        expectedRevision: 1
      })
      expect(project.metadata).toMatchObject({ visibility: Visibility.Public, revision: 2 })
      expect(editing.dirty).toBe(false)

      await unpublishProject(project, editing)
      expect(updateProject).toHaveBeenCalledTimes(3)
      expect(updateProject).toHaveBeenLastCalledWith('alice', 'lesson', {
        visibility: Visibility.Private,
        expectedRevision: 2
      })
      expect(project.metadata).toMatchObject({ visibility: Visibility.Private, revision: 3, releaseCount: 4 })
    } finally {
      dispose()
    }
  })

  it('waits for the release before applying a requested visibility change', async () => {
    const { project, editing, dispose } = setup(Visibility.Public)
    try {
      let finishRelease!: () => void
      const release = new Promise<void>((resolve) => {
        finishRelease = resolve
      })
      vi.mocked(createProjectRelease).mockImplementationOnce(async () => {
        await release
        return { id: 'first', projectRevision: 2 } as Awaited<ReturnType<typeof createProjectRelease>>
      })
      vi.mocked(updateProject).mockResolvedValueOnce({
        visibility: Visibility.Private,
        revision: 3,
        releaseCount: 1
      } as ProjectData)
      const publishing = publishCourse(project, editing, 'First release')
      await vi.waitFor(() => expect(createProjectRelease).toHaveBeenCalledOnce())
      const makingPrivate = unpublishProject(project, editing)
      expect(updateProject).not.toHaveBeenCalled()
      expect(project.metadata.releaseCount).toBe(0)
      finishRelease()
      await Promise.all([publishing, makingPrivate])
      expect(vi.mocked(updateProject).mock.lastCall?.[2].expectedRevision).toBe(2)
      expect(project.metadata).toMatchObject({ visibility: Visibility.Private, revision: 3, releaseCount: 1 })
    } finally {
      dispose()
    }
  })

  it('stops cloud writes when a concurrent edit prevents the first release', async () => {
    const { project, editing, dispose } = setup(Visibility.Private)
    try {
      vi.mocked(updateProject).mockResolvedValueOnce({
        owner: 'alice',
        name: 'lesson',
        visibility: Visibility.Public,
        revision: 2,
        releaseCount: 0
      } as ProjectData)
      const stale = new ApiException(ApiExceptionCode.errorProjectStateMismatch, 'stale revision', {
        req: new Request('https://example.test/projects/alice/lesson/releases')
      })
      vi.mocked(createProjectRelease).mockRejectedValueOnce(stale)
      await expect(publishCourse(project, editing, 'First release')).rejects.toBe(stale)
      await expect(unpublishProject(project, editing)).rejects.toBe(stale)
      expect(updateProject).toHaveBeenCalledOnce()
      expect(project.metadata).toMatchObject({ revision: 2, releaseCount: 0, visibility: Visibility.Public })
      expect(editing.conflict).toBe(stale)
    } finally {
      dispose()
    }
  })

  it('keeps the saved revision public and reuses it if release creation needs a retry', async () => {
    const { project, editing, dispose } = setup(Visibility.Private)
    try {
      vi.mocked(updateProject).mockResolvedValueOnce({
        owner: 'alice',
        name: 'lesson',
        visibility: Visibility.Public,
        revision: 8,
        releaseCount: 0
      } as ProjectData)
      vi.mocked(createProjectRelease).mockRejectedValueOnce(new Error('service unavailable'))
      await expect(publishCourse(project, editing, 'New instructions')).rejects.toThrow('the course is now public')
      expect(project.metadata.visibility).toBe(Visibility.Public)
      expect(project.metadata.revision).toBe(8)
      expect(project.metadata.releaseCount).toBe(0)
      await publishCourse(project, editing, 'Updated instructions after retry')
      expect(updateProject).toHaveBeenCalledOnce()
      expect(createProjectRelease).toHaveBeenLastCalledWith(
        'alice',
        'lesson',
        expect.objectContaining({ expectedProjectRevision: 8, description: 'Updated instructions after retry' }),
        expect.any(AbortSignal)
      )
      expect(project.metadata.releaseCount).toBe(1)
    } finally {
      dispose()
    }
  })
  it('rejects invalid imports and keeps a valid imported draft for retry after save failure', async () => {
    const { project, editing, dispose } = setup(Visibility.Public)
    const history = new History(project)
    try {
      project.setPrompt('Unsaved work')
      project.setMetadata({ displayName: 'Original', description: 'Original summary', releaseCount: 3 })
      const info = { displayName: 'Imported', type: ProjectType.GuidedCourse }
      const validFiles = {
        'index.json': fromConfig('index.json', { entrypoint: '/' }),
        'prompt.md': fromText('prompt.md', 'Imported prompt')
      }
      const wrongType = await xbpHelpers.save({
        metadata: { ...info, type: ProjectType.PlaygroundCourse },
        files: validFiles
      })
      await expect(replaceProjectFromXbp(project, editing, wrongType, history)).rejects.toThrow('same project type')
      const incomplete = await xbpHelpers.save({ metadata: info, files: { 'index.json': validFiles['index.json'] } })
      await expect(replaceProjectFromXbp(project, editing, incomplete, history)).rejects.toThrow('prompt.md')
      expect(updateProject).not.toHaveBeenCalled()

      const file = await xbpHelpers.save({ metadata: info, files: validFiles })
      expect(project.prompt).toBe('Unsaved work')
      await replaceProjectFromXbp(project, editing, file, history)
      expect(updateProject).not.toHaveBeenCalled()
      vi.mocked(updateProject).mockRejectedValueOnce(new Error('Server rejected the update'))
      await nextTick()
      await expect(editing.flushSaving()).rejects.toThrow('Server rejected')
      expect(project.metadata).toMatchObject({
        name: 'lesson',
        displayName: 'Imported',
        description: '',
        visibility: Visibility.Public,
        releaseCount: 3,
        revision: 1
      })
      expect(project.prompt).toBe('Imported prompt')
      expect(editing.dirty).toBe(true)
      vi.mocked(updateProject).mockResolvedValueOnce({
        visibility: Visibility.Public,
        releaseCount: 3,
        revision: 2
      } as ProjectData)
      await nextTick()
      await editing.flushSaving()
      expect(vi.mocked(updateProject).mock.lastCall?.[2]).toMatchObject({
        displayName: 'Imported',
        files: { 'prompt.md': expect.stringContaining('Imported') }
      })
    } finally {
      dispose()
    }
  })

  it('records a Playground import in the existing file history', async () => {
    const project = new PlaygroundCourseProject()
    const scope = effectScope()
    try {
      const files = createStarterCourseFiles({ 'assets/index.json': fromConfig('index.json', {}) })
      await project.loadFiles(files)
      const originalCode = project.courseCode
      const editing = openDraft(project, scope)
      const history = new History(project)
      const editedCode = 'onStart => { showMessage "Edited" }'
      const importedCode = 'onStart => { showMessage "Imported" }'
      await history.doAction({ name: { en: 'Edit code', zh: '编辑代码' } }, async () => {
        project.setCourseCode(editedCode)
      })
      const file = await xbpHelpers.save({
        metadata: { type: ProjectType.PlaygroundCourse },
        files: { ...files, 'main_course.gox': fromText('main_course.gox', importedCode) }
      })

      await replaceProjectFromXbp(project, editing, file, history)
      expect(project.courseCode).toBe(importedCode)
      await history.undo()
      expect(project.courseCode).toBe(editedCode)
      await history.undo()
      expect(project.courseCode).toBe(originalCode)
      await history.redo()
      await history.redo()
      expect(project.courseCode).toBe(importedCode)
    } finally {
      scope.stop()
      project.dispose()
    }
  })
})
