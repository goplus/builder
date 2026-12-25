import { startVideoDimensionsUpdate } from '../../playground-lesson/video-dimensions'
import { cloudStorage, CloudProject } from '@/models/common/cloud/storage'
import { createEditorFlush } from '@/components/editor/common/flush'
import { mockProjectData, mockCloudProject } from '@/models/common/cloud/test'
import { projectMetadata } from '@/models/project'
import { mount } from '@vue/test-utils'
import { effectScope, nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readVideoDimensions } from '@/utils/video'
import type { LocaleMessage } from '@/utils/i18n'
import { ApiException, ApiExceptionCode } from '@/apis/common/exception'
import { ProjectType, Visibility, getProject, updateProject, type ProjectData } from '@/apis/project'
import { makeProject } from '@/apis/project-test'
import { createProjectRelease } from '@/apis/project-release'
import * as cloud from '@/models/common/cloud/file'
import { fromConfig, fromText, toConfig } from '@/models/common/file'
import { xbpHelpers } from '@/models/common/xbp'
import { GuidedLessonProject } from '@/models/guided-lesson/project'
import { PlaygroundLessonProject } from '@/models/playground-lesson/project'
import { CloudEditing } from '@/components/editor/common/editing'
import { History } from '@/components/editor/common/history'
import { useUnpublishProject } from '@/components/project/common'
import EditorProjectDisplayName from '../navbar/EditorProjectDisplayName.vue'
import { replaceProjectFromXbp } from '../navbar/NavbarImportProjectItem.vue'
import { updateLessonThumbnail } from './LessonProjectEditorNavbar.vue'
import { createStarterLessonFiles } from '../../playground-lesson/starter'

vi.mock('@/models/common/hash', async (original) => ({
  ...(await original<typeof import('@/models/common/hash')>()),
  hashFileCollection: async () => 'hash'
}))
vi.mock('@/apis/project', async (original) => ({
  ...(await original<typeof import('@/apis/project')>()),
  updateProject: vi.fn(),
  getProject: vi.fn()
}))
vi.mock('@/apis/project-release', () => ({ createProjectRelease: vi.fn() }))
vi.mock('@/models/project', async (original) => ({
  ...(await original<typeof import('@/models/project')>()),
  generateReleaseName: () => 'v1.0.0'
}))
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

describe('lesson draft persistence', () => {
  const unpublishProject = useUnpublishProject()
  beforeEach(() => {
    vi.mocked(createProjectRelease, { partial: true }).mockImplementation(async (_owner, _name, params) => ({
      projectRevision: params.expectedProjectRevision + 1
    }))
  })
  afterEach(() => vi.resetAllMocks())

  function openDraft(
    project: GuidedLessonProject | PlaygroundLessonProject,
    scope: ReturnType<typeof effectScope>,
    visibility = Visibility.Private,
    releaseCount = 0
  ) {
    return scope.run(() => {
      const editing = new CloudEditing(
        project,

        () => true,
        { username: 'alice' },
        { confirmDiscardOtherBackup: vi.fn(), confirmDiscardStaleBackup: vi.fn(), openProject: vi.fn() },
        mockCloudProject({ owner: 'alice', name: 'lesson', id: 'lesson-id', visibility, releaseCount })
      )
      editing.disposeOnSignal(project.getSignal())
      editing.startEditing()
      return editing
    })!
  }

  function setup(visibility: Visibility, releaseCount = 0) {
    const project = new GuidedLessonProject()
    project.setEntrypoint('/tutorials')
    project.setMetadata({ displayName: 'Lesson' })
    const scope = effectScope()
    const editing = openDraft(project, scope, visibility, releaseCount)
    const history = new History(project, editing.mutex)
    const editor = { project, editing, history, cloudProject: editing.cloudProject!, ...createEditorFlush(editing) }
    return {
      editor,
      project,
      editing,
      history,
      dispose: () => {
        scope.stop()
        project.dispose()
      }
    }
  }

  it.each([
    { result: 'available', dimensions: { width: 640, height: 360 } },
    { result: 'unavailable', dimensions: null }
  ])('autosaves an existing Playground video when its dimensions are $result', async ({ dimensions }) => {
    const project = new PlaygroundLessonProject()
    const scope = effectScope()
    const manifestPath = 'assets/videos/intro/index.json'
    const manifest = { path: 'video.mp4', builder_id: 'intro' }
    const save = vi.spyOn(CloudProject.prototype, 'save')
    vi.mocked(updateProject).mockResolvedValue(mockProjectData({ owner: 'alice', name: 'lesson', revision: 2 }))
    try {
      await project.loadFiles({
        ...createStarterLessonFiles({ 'assets/index.json': fromConfig('index.json', {}) }),
        [manifestPath]: fromConfig('index.json', manifest),
        'assets/videos/intro/video.mp4': fromText('video.mp4', 'video')
      })
      project.setMetadata({ displayName: 'Lesson' })
      if (dimensions) vi.mocked(readVideoDimensions).mockResolvedValue(dimensions)
      else vi.mocked(readVideoDimensions).mockRejectedValue(new Error('Video metadata unavailable'))

      vi.useFakeTimers()
      openDraft(project, scope)
      startVideoDimensionsUpdate(project, project.getSignal())
      project.setLessonCode('onStart => { showVideo "intro" }')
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

  it('autosaves while video dimensions are pending, then saves the completed dimensions', async () => {
    vi.useFakeTimers()
    const project = new PlaygroundLessonProject()
    const scope = effectScope()
    const path = 'assets/videos/intro/index.json'
    const save = vi.spyOn(CloudProject.prototype, 'save')
    vi.mocked(updateProject).mockResolvedValue(mockProjectData({ owner: 'alice', name: 'lesson', revision: 2 }))
    try {
      await project.loadFiles({
        ...createStarterLessonFiles({ 'assets/index.json': fromConfig('index.json', {}) }),
        [path]: fromConfig('index.json', { path: 'video.mp4', builder_id: 'intro' }),
        'assets/videos/intro/video.mp4': fromText('video.mp4', 'video')
      })
      let finish!: () => void
      vi.mocked(readVideoDimensions).mockReturnValue(
        new Promise((resolve) => {
          finish = () => resolve({ width: 640, height: 360 })
        })
      )
      openDraft(project, scope)
      const wait = startVideoDimensionsUpdate(project, project.getSignal())
      project.setMetadata({ displayName: 'Lesson' })
      await vi.advanceTimersByTimeAsync(1600)
      expect(save).toHaveBeenCalledOnce()
      expect(await toConfig(save.mock.calls[0][0].files[path]!)).not.toHaveProperty('width')
      finish()
      await wait()
      await vi.advanceTimersByTimeAsync(1600)
      expect(save).toHaveBeenCalledTimes(2)
      expect(await toConfig(save.mock.calls[1][0].files[path]!)).toMatchObject({ width: 640, height: 360 })
    } finally {
      save.mockRestore()
      scope.stop()
      project.dispose()
      vi.useRealTimers()
    }
  })

  it('saves and publishes a Guided draft with an empty entrypoint', async () => {
    const { project, editing, editor, dispose } = setup(Visibility.Private)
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
      await editor.flushSaving()
      await editor.cloudProject.publish('New instructions', editing.getSignal())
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
    const { project, editing, editor, dispose } = setup(Visibility.Public)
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
      const publishing = editor
        .flushSaving()
        .then(() => editor.cloudProject.publish('Explain the landing step', editing.getSignal()))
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
    const { project, editing, editor, dispose } = setup(Visibility.Private)
    try {
      project.setPrompt('unpublished draft')
      vi.mocked(updateProject).mockRejectedValueOnce(new Error('offline'))
      await expect(editor.flushSaving()).rejects.toThrow('offline')
      expect(createProjectRelease).not.toHaveBeenCalled()
      expect(editing.dirty).toBe(true)
      expect(editing.savingError).not.toBeNull()
      vi.mocked(updateProject).mockResolvedValueOnce({
        owner: 'alice',
        name: 'lesson',
        visibility: Visibility.Private,
        revision: 2
      } as ProjectData)
      vi.mocked(updateProject).mockResolvedValueOnce({ visibility: Visibility.Public, revision: 3 } as ProjectData)
      await editor.flushSaving()
      await editor.cloudProject.publish('New instructions', editing.getSignal())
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

  it('retains a failed cover edit, retries it with pending files and undoes it independently', async () => {
    const { project, editing, history, editor, dispose } = setup(Visibility.Private)
    try {
      const oldThumbnail = cloud.createFileWithUniversalUrl('kodo://bucket/old.png')
      const thumbnail = cloud.createFileWithUniversalUrl('kodo://bucket/new.webp')
      project.setMetadata({ thumbnail: oldThumbnail })
      project.setPrompt('Unfinished edits')
      const editedFiles = project.exportFiles()
      vi.mocked(updateProject).mockRejectedValueOnce(new Error('offline'))
      await expect(updateLessonThumbnail(editor, thumbnail)).rejects.toThrow('offline')
      expect(project.metadata.thumbnail).toBe(thumbnail)
      expect(editing.cloudProject?.projectData.revision).toBe(1)
      expect(editing.dirty).toBe(true)
      vi.mocked(updateProject).mockResolvedValueOnce({
        owner: 'alice',
        name: 'lesson',
        revision: 2,
        thumbnail: 'kodo://bucket/new.webp'
      } as ProjectData)
      await updateLessonThumbnail(editor, thumbnail)
      expect(vi.mocked(updateProject).mock.lastCall?.[2]).toMatchObject({
        thumbnail: 'kodo://bucket/new.webp',
        expectedRevision: 1,
        files: { 'prompt.md': expect.stringContaining('Unfinished') }
      })
      expect(editing.cloudProject?.projectData.revision).toBe(2)
      expect(editing.dirty).toBe(false)
      await history.undo()
      expect(project.metadata.thumbnail).toBe(oldThumbnail)
      expect(project.exportFiles()).toBe(editedFiles)
      expect(history.getUndoAction()).toBeNull()
      expect(editing.dirty).toBe(true)
      vi.mocked(updateProject).mockResolvedValueOnce({ revision: 3 } as ProjectData)
      await updateLessonThumbnail(editor, null)
      expect(project.metadata.thumbnail).toBeNull()
      expect(vi.mocked(updateProject).mock.lastCall?.[2]).toMatchObject({ thumbnail: '', expectedRevision: 2 })
    } finally {
      dispose()
    }
  })

  it('saves an XBP that only changes metadata and reopens the draft via the cloud adapter', async () => {
    const { project, editing, history, dispose } = setup(Visibility.Private)
    const reopened = new GuidedLessonProject()
    try {
      cloud.cloudFileHelpers.setConfig({ baseUrl: 'https://usercontent.example', bucket: 'test' })
      let record = {
        ...makeProject('lesson'),
        type: ProjectType.GuidedLesson,
        displayName: 'Lesson',
        visibility: Visibility.Private
      }
      vi.mocked(updateProject).mockImplementation(async (owner, name, { expectedRevision, ...updates }) => {
        expect([owner, name, expectedRevision]).toEqual(['alice', 'lesson', record.revision])
        record = { ...record, ...updates, revision: record.revision + 1 }
        return record
      })
      vi.mocked(getProject).mockImplementation(async () => record)
      const files = project.exportFiles()
      const metadata = {
        ...project.export().metadata,
        displayName: 'Imported',
        description: 'Summary',
        instructions: 'Try it',
        aiDescription: 'AI summary',
        aiDescriptionHash: 'source'
      }
      const file = await xbpHelpers.save({ metadata, files })
      expect(editing.saving).toBe(false)
      await replaceProjectFromXbp(editing, history, file)
      expect(project.exportFiles()).toBe(files)
      await editing.flushSaving()
      expect(updateProject).toHaveBeenCalledOnce()
      expect(editing.dirty).toBe(false)
      const loaded = await cloudStorage.open('alice', 'lesson')
      await reopened.load(await loaded.getProject())
      expect(loaded.projectData).toMatchObject({ revision: 2, owner: 'alice', name: 'lesson' })
      expect(reopened.metadata).toEqual(metadata)
      expect(reopened.metadata).not.toHaveProperty('revision')
      await history.undo()
      expect(project.metadata.displayName).toBe('Lesson')
      expect(project.metadata.aiDescription).toBeNull()
      expect(project.metadata.aiDescriptionHash).toBeNull()
      await editing.flushSaving()
      expect(record.revision).toBe(3)
      expect(record.displayName).toBe('Lesson')
      expect(record.files['builder-ai-description.md']).toBeUndefined()
    } finally {
      dispose()
      reopened.dispose()
    }
  })

  it.each([undefined, ''])('keeps the cloud title when an imported XBP title is %j', async (displayName) => {
    const { project, editing, history, dispose } = setup(Visibility.Private)
    try {
      project.setMetadata({ description: 'Old', aiDescription: 'Old', aiDescriptionHash: 'hash' })
      const file = await xbpHelpers.save({
        metadata: projectMetadata(project.type, { displayName }),
        files: project.exportFiles()
      })
      await replaceProjectFromXbp(editing, history, file)
      expect(project.metadata).toMatchObject({
        displayName: 'Lesson',
        description: '',
        aiDescription: null,
        aiDescriptionHash: null
      })
      vi.mocked(updateProject).mockResolvedValueOnce({ revision: 2 } as ProjectData)
      await editing.flushSaving()
      expect(updateProject).toHaveBeenCalledWith(
        'alice',
        'lesson',
        expect.objectContaining({ displayName: 'Lesson', expectedRevision: 1 })
      )
    } finally {
      dispose()
    }
  })

  it('saves a title after an in-flight file save and publishes the resulting revision', async () => {
    const { project, editing, editor, dispose } = setup(Visibility.Public)
    const title = mount(EditorProjectDisplayName, {
      props: { editor },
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
      const publishing = editor
        .flushSaving()
        .then(() => editor.cloudProject.publish('Updated lesson', editing.getSignal()))
      expect(updateProject).toHaveBeenCalledOnce()
      expect(createProjectRelease).not.toHaveBeenCalled()
      finishSave(saved)
      await Promise.all([saving, publishing])
      expect(updateProject).toHaveBeenCalledTimes(2)
      expect(vi.mocked(updateProject).mock.lastCall?.[2]).toMatchObject({ displayName: 'Landing', expectedRevision: 2 })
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

  it('retries unpublishing without flushing edits and autosaves them privately at the new revision', async () => {
    vi.useFakeTimers()
    const { project, editing, editor, dispose } = setup(Visibility.Public)
    try {
      project.setPrompt('Work in progress')
      vi.mocked(updateProject)
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValueOnce({ visibility: Visibility.Private, revision: 2, releaseCount: 4 } as ProjectData)
        .mockResolvedValueOnce({ visibility: Visibility.Private, revision: 3, releaseCount: 4 } as ProjectData)

      await expect(unpublishProject(editor.cloudProject)).rejects.toThrow('offline')
      expect(updateProject).toHaveBeenCalledExactlyOnceWith('alice', 'lesson', {
        visibility: Visibility.Private,
        expectedRevision: 1
      })
      expect(editor.cloudProject.projectData).toMatchObject({ visibility: Visibility.Public, revision: 1 })
      expect(editing.dirty).toBe(true)

      await unpublishProject(editor.cloudProject)
      expect(updateProject).toHaveBeenCalledTimes(2)
      expect(updateProject).toHaveBeenLastCalledWith('alice', 'lesson', {
        visibility: Visibility.Private,
        expectedRevision: 1
      })
      expect(editor.cloudProject.projectData).toMatchObject({
        visibility: Visibility.Private,
        revision: 2,
        releaseCount: 4
      })
      expect(editing.dirty).toBe(true)

      await vi.advanceTimersByTimeAsync(1600)
      expect(updateProject).toHaveBeenCalledTimes(3)
      expect(updateProject).toHaveBeenLastCalledWith(
        'alice',
        'lesson',
        expect.objectContaining({
          files: expect.any(Object),
          visibility: Visibility.Private,
          expectedRevision: 2
        })
      )
      expect(editing.dirty).toBe(false)
    } finally {
      dispose()
      vi.useRealTimers()
    }
  })

  it('waits for the release before applying a requested visibility change', async () => {
    const { editing, editor, dispose } = setup(Visibility.Public)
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
      const publishing = editor.cloudProject.publish('First release', editing.getSignal())
      await vi.waitFor(() => expect(createProjectRelease).toHaveBeenCalledOnce())
      const makingPrivate = unpublishProject(editor.cloudProject)
      expect(updateProject).not.toHaveBeenCalled()
      expect(editing.cloudProject?.projectData.releaseCount).toBe(0)
      finishRelease()
      await Promise.all([publishing, makingPrivate])
      expect(vi.mocked(updateProject).mock.lastCall?.[2].expectedRevision).toBe(2)
      expect(editing.cloudProject?.projectData).toMatchObject({
        visibility: Visibility.Private,
        revision: 3,
        releaseCount: 1
      })
    } finally {
      dispose()
    }
  })

  it('stops cloud writes when a concurrent edit prevents the first release', async () => {
    const { editing, editor, dispose } = setup(Visibility.Private)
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
      await expect(editor.cloudProject.publish('First release', editing.getSignal())).rejects.toBe(stale)
      await expect(unpublishProject(editor.cloudProject)).rejects.toBe(stale)
      expect(updateProject).toHaveBeenCalledOnce()
      expect(editing.cloudProject?.projectData).toMatchObject({
        revision: 2,
        releaseCount: 0,
        visibility: Visibility.Public
      })
      expect(editing.conflict).toBe(stale)
    } finally {
      dispose()
    }
  })

  it('keeps the saved revision public and reuses it if release creation needs a retry', async () => {
    const { editing, editor, dispose } = setup(Visibility.Private)
    try {
      vi.mocked(updateProject).mockResolvedValueOnce({
        owner: 'alice',
        name: 'lesson',
        visibility: Visibility.Public,
        revision: 8,
        releaseCount: 0
      } as ProjectData)
      vi.mocked(createProjectRelease).mockRejectedValueOnce(new Error('service unavailable'))
      await expect(editor.cloudProject.publish('New instructions', editing.getSignal())).rejects.toThrow(
        'The project is public'
      )
      expect(editing.cloudProject?.projectData.visibility).toBe(Visibility.Public)
      expect(editing.cloudProject?.projectData.revision).toBe(8)
      expect(editing.cloudProject?.projectData.releaseCount).toBe(0)
      await editor.cloudProject.publish('Updated instructions after retry', editing.getSignal())
      expect(updateProject).toHaveBeenCalledOnce()
      expect(createProjectRelease).toHaveBeenLastCalledWith(
        'alice',
        'lesson',
        expect.objectContaining({ expectedProjectRevision: 8, description: 'Updated instructions after retry' }),
        expect.any(AbortSignal)
      )
      expect(editing.cloudProject?.projectData.releaseCount).toBe(1)
    } finally {
      dispose()
    }
  })
  it('rejects invalid imports and keeps a valid imported draft for retry after save failure', async () => {
    const { project, editing, history, dispose } = setup(Visibility.Public, 3)
    try {
      project.setPrompt('Unsaved work')
      project.setMetadata({ displayName: 'Original', description: 'Original summary' })
      const info = projectMetadata(ProjectType.GuidedLesson, { displayName: 'Imported' })
      const validFiles = {
        'index.json': fromConfig('index.json', { entrypoint: '/' }),
        'prompt.md': fromText('prompt.md', 'Imported prompt')
      }
      const wrongType = await xbpHelpers.save({
        metadata: { ...info, type: ProjectType.PlaygroundLesson },
        files: validFiles
      })
      await expect(replaceProjectFromXbp(editing, history, wrongType)).rejects.toThrow('same project type')
      await history.doAction({ name: { en: 'Edit', zh: '编辑' } }, () => project.setPrompt('Later'))
      await history.undo()
      const redo = history.getRedoAction()
      const incomplete = await xbpHelpers.save({ metadata: info, files: { 'index.json': validFiles['index.json'] } })
      await expect(replaceProjectFromXbp(editing, history, incomplete)).rejects.toThrow('prompt.md')
      expect(history.getUndoAction()).toBeNull()
      expect(history.getRedoAction()).toBe(redo)
      expect(updateProject).not.toHaveBeenCalled()

      const file = await xbpHelpers.save({ metadata: info, files: validFiles })
      expect(project.prompt).toBe('Unsaved work')
      await replaceProjectFromXbp(editing, history, file)
      expect(updateProject).not.toHaveBeenCalled()
      vi.mocked(updateProject).mockRejectedValueOnce(new Error('Server rejected the update'))
      await nextTick()
      await expect(editing.flushSaving()).rejects.toThrow('Server rejected')
      expect(project.metadata).toMatchObject({ displayName: 'Imported', description: '' })
      expect(editing.cloudProject?.projectData).toMatchObject({
        name: 'lesson',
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
    const project = new PlaygroundLessonProject()
    const scope = effectScope()
    try {
      const files = createStarterLessonFiles({ 'assets/index.json': fromConfig('index.json', {}) })
      await project.loadFiles(files)
      const originalCode = project.lessonCode
      const editing = openDraft(project, scope)
      const history = new History(project, editing.mutex)
      const editedCode = 'onStart => { showMessage "Edited" }'
      const importedCode = 'onStart => { showMessage "Imported" }'
      await history.doAction({ name: { en: 'Edit code', zh: '编辑代码' } }, async () => {
        project.setLessonCode(editedCode)
      })
      const file = await xbpHelpers.save({
        metadata: projectMetadata(ProjectType.PlaygroundLesson, { displayName: 'Lesson' }),
        files: { ...files, 'main_lesson.gox': fromText('main_lesson.gox', importedCode) }
      })

      await replaceProjectFromXbp(editing, history, file)
      expect(project.lessonCode).toBe(importedCode)
      await history.undo()
      expect(project.lessonCode).toBe(editedCode)
      await history.undo()
      expect(project.lessonCode).toBe(originalCode)
      await history.redo()
      await history.redo()
      expect(project.lessonCode).toBe(importedCode)
    } finally {
      scope.stop()
      project.dispose()
    }
  })
})
