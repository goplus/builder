import { flushPromises, mount } from '@vue/test-utils'
import { effectScope, h, nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi, onTestFinished } from 'vitest'
import { FS } from '@/models/common/fs'
import { initDayjs } from '@/setup/dayjs'
import { zip } from '@/utils/zip'
import { readVideoDimensions } from '@/utils/video'
import type { LocaleMessage } from '@/utils/i18n'
import { ApiException, ApiExceptionCode } from '@/apis/common/exception'
import { ProjectType, Visibility, getProject, updateProject, type ProjectRecordData } from '@/apis/project'
import { makeProject } from '@/apis/project-test'
import { createProjectRelease } from '@/apis/project-release'
import { makeSignedInMock } from '@/stores/user/test'
import { CloudStorage } from '@/stores/cloud'
import { mockProjectRecordData, mockCloudRecord } from '@/models/common/cloud/test'
import { defaultProjectMetadata } from '@/models/project'
import * as cloud from '@/models/common/cloud/file'
import { fromConfig, fromText, toConfig } from '@/models/common/file'
import { xbpHelpers } from '@/models/common/xbp'
import { GuidedLessonProject } from '@/models/guided-lesson/project'
import { PlaygroundLessonProject } from '@/models/playground-lesson/project'
import ThumbnailUploader from '@/components/course/management/ThumbnailUploader.vue'
import { CloudEditing } from '@/components/editor/common/editing'
import { useUnpublishProject } from '@/components/project/common'
import { VideoDimensionsUpdater } from '../../playground-lesson/video-dimensions-updater'
import { deferred } from '../test'
import EditorProjectDisplayName from '../navbar/EditorProjectDisplayName.vue'
import { replaceProjectFromXbp } from '../navbar/NavbarImportProjectItem.vue'
import { createStarterLessonFiles } from '../../playground-lesson/starter'
import LessonEditorStateProvider from './LessonEditorStateProvider.vue'
import LessonProjectPublishModal from './LessonProjectPublishModal.vue'
import { LessonEditorState } from './editor-state'
import LessonProjectThumbnailModal from './LessonProjectThumbnailModal.vue'

initDayjs()

vi.mock('@/models/common/hash', async (original) => ({
  ...(await original<typeof import('@/models/common/hash')>()),
  hashFileCollection: async () => 'hash'
}))
vi.mock('@/apis/project', async (original) => ({
  ...(await original<typeof import('@/apis/project')>()),
  updateProject: vi.fn(),
  getProject: vi.fn()
}))
vi.mock('@/apis/project-release', () => ({ createProjectRelease: vi.fn(), projectReleaseDescriptionMaxLength: 1000 }))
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

const cloudStorage = new CloudStorage(makeSignedInMock('alice'))

describe('lesson draft persistence', () => {
  const unpublishProject = useUnpublishProject()
  beforeEach(() => {
    vi.mocked(createProjectRelease, { partial: true }).mockImplementation(async (_owner, _name, params) => ({
      projectRevision: params.expectedProjectRevision + 1
    }))
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.resetAllMocks()
  })

  function openDraft(
    project: GuidedLessonProject | PlaygroundLessonProject,
    scope: ReturnType<typeof effectScope>,
    visibility = Visibility.Private,
    releaseCount = 0
  ) {
    return scope.run(() => {
      const cloudRecord = mockCloudRecord({
        owner: 'alice',
        name: 'lesson',
        id: 'lesson-id',
        visibility,
        releaseCount
      })
      const editing = new CloudEditing(
        project,
        () => true,
        { confirmDiscardOtherBackup: vi.fn(), confirmDiscardStaleBackup: vi.fn(), openProject: vi.fn() },
        cloudRecord
      )
      editing.disposeOnSignal(project.getSignal())
      editing.init()
      return { editing, cloudRecord }
    })!
  }

  function setup(visibility: Visibility, releaseCount = 0) {
    const project = new GuidedLessonProject(new FS())
    project.setEntrypoint('/tutorials')
    project.setDisplayName('Lesson')
    const scope = effectScope()
    const { editing, cloudRecord } = openDraft(project, scope, visibility, releaseCount)
    const { history } = editing
    const editor = new LessonEditorState(project, editing, cloudRecord, () => null)
    onTestFinished(() => {
      scope.stop()
      project.dispose()
    })
    return { editor, project, editing, history }
  }

  function mountDialog(
    editor: LessonEditorState,
    modal: typeof LessonProjectPublishModal | typeof LessonProjectThumbnailModal
  ) {
    const wrapper = mount(LessonEditorStateProvider, {
      props: { state: editor },
      slots: { default: () => h(modal, { visible: true }) },
      global: {
        mocks: { $t: (message: LocaleMessage) => message.en },
        directives: { radar: {} },
        stubs: {
          ThumbnailUploader: true,
          UIFormDialog: { template: '<div><slot /></div>' },
          ReleaseDescriptionField: {
            props: ['value'],
            template: `<input :value="value" @input="$emit('update:value', $event.target.value)" />`
          }
        }
      }
    })
    onTestFinished(() => wrapper.unmount())
    return wrapper
  }

  function openPublishDialog(editor: LessonEditorState) {
    const dialog = mountDialog(editor, LessonProjectPublishModal).getComponent(LessonProjectPublishModal)
    return {
      async submit(description: string) {
        await dialog.get('input').setValue(description)
        await dialog.get('form').trigger('submit')
      },
      resolved: () => dialog.emitted('resolved')
    }
  }

  it.each([
    { result: 'available', dimensions: { width: 640, height: 360 } },
    { result: 'unavailable', dimensions: null }
  ])('autosaves an existing Playground video when its dimensions are $result', async ({ dimensions }) => {
    const project = new PlaygroundLessonProject(new FS())
    const scope = effectScope()
    const manifestPath = 'assets/videos/intro/index.json'
    const manifest = { path: 'video.mp4', builder_id: 'intro' }
    const upload = vi.spyOn(cloud, 'saveFiles').mockResolvedValue({ fileCollection: {}, fileCollectionHash: 'hash' })
    const save = vi
      .mocked(updateProject)
      .mockResolvedValue(mockProjectRecordData({ owner: 'alice', name: 'lesson', revision: 2 }))
    try {
      await project.load({
        metadata: project.export().metadata,
        files: {
          ...createStarterLessonFiles({ 'assets/index.json': fromConfig('index.json', {}) }),
          [manifestPath]: fromConfig('index.json', manifest),
          'assets/videos/intro/video.mp4': fromText('video.mp4', 'video')
        }
      })
      project.setDisplayName('Lesson')
      if (dimensions) vi.mocked(readVideoDimensions).mockResolvedValue(dimensions)
      else vi.mocked(readVideoDimensions).mockRejectedValue(new Error('Video metadata unavailable'))

      vi.useFakeTimers()
      const { editing } = openDraft(project, scope)
      editing.registerUpdater(new VideoDimensionsUpdater(project, editing.mutex))
      project.setLessonCode('onStart => { showVideo "intro" }')
      await nextTick()
      await vi.advanceTimersByTimeAsync(1500)

      await vi.advanceTimersByTimeAsync(1500)
      expect(readVideoDimensions).toHaveBeenCalled()
      expect(save).toHaveBeenCalledOnce()
      expect(await toConfig(upload.mock.calls[0][0][manifestPath]!)).toEqual({
        ...manifest,
        ...dimensions
      })
    } finally {
      upload.mockRestore()
      scope.stop()
      project.dispose()
      vi.useRealTimers()
    }
  })

  it('autosaves while video dimensions are pending, then saves the completed dimensions', async () => {
    vi.useFakeTimers()
    const project = new PlaygroundLessonProject(new FS())
    const scope = effectScope()
    const path = 'assets/videos/intro/index.json'
    const upload = vi.spyOn(cloud, 'saveFiles').mockResolvedValue({ fileCollection: {}, fileCollectionHash: 'hash' })
    const save = vi
      .mocked(updateProject)
      .mockResolvedValue(mockProjectRecordData({ owner: 'alice', name: 'lesson', revision: 2 }))
    try {
      await project.load({
        metadata: project.export().metadata,
        files: {
          ...createStarterLessonFiles({ 'assets/index.json': fromConfig('index.json', {}) }),
          [path]: fromConfig('index.json', { path: 'video.mp4', builder_id: 'intro' }),
          'assets/videos/intro/video.mp4': fromText('video.mp4', 'video')
        }
      })
      let finish!: () => void
      vi.mocked(readVideoDimensions).mockReturnValue(
        new Promise((resolve) => {
          finish = () => resolve({ width: 640, height: 360 })
        })
      )
      const { editing } = openDraft(project, scope)
      editing.registerUpdater(new VideoDimensionsUpdater(project, editing.mutex))
      project.setDisplayName('Lesson')
      await vi.advanceTimersByTimeAsync(1600)
      expect(save).toHaveBeenCalledOnce()
      expect(await toConfig(upload.mock.calls[0][0][path]!)).not.toHaveProperty('width')
      await editing.flushSaving()
      finish()
      await vi.advanceTimersByTimeAsync(1600)
      expect(save).toHaveBeenCalledTimes(2)
      expect(await toConfig(upload.mock.calls[1][0][path]!)).toMatchObject({
        width: 640,
        height: 360
      })
    } finally {
      upload.mockRestore()
      scope.stop()
      project.dispose()
      vi.useRealTimers()
    }
  })

  it('saves and publishes a Guided draft with an empty entrypoint', async () => {
    const { project, editing, editor } = setup(Visibility.Private)
    project.setEntrypoint('')
    vi.mocked(updateProject).mockResolvedValue({
      owner: 'alice',
      name: 'lesson',
      visibility: Visibility.Private,
      revision: 2
    } as ProjectRecordData)
    await nextTick()
    await editing.flushSaving()
    expect(editing.dirty).toBe(false)
    expect(updateProject).toHaveBeenCalledOnce()
    vi.mocked(updateProject).mockResolvedValueOnce({ visibility: Visibility.Public, revision: 3 } as ProjectRecordData)
    const dialog = openPublishDialog(editor)
    await dialog.submit('New instructions')
    await vi.waitFor(() => expect(dialog.resolved()).toHaveLength(1))
    expect(createProjectRelease).toHaveBeenCalledWith(
      'alice',
      'lesson',
      expect.objectContaining({ expectedProjectRevision: 3 }),
      expect.any(AbortSignal)
    )
  })

  it('publishes the edited snapshot even when an older autosave is in flight', async () => {
    const { project, editing, editor } = setup(Visibility.Public)
    const { promise, resolve: finishAutosave } = deferred<ProjectRecordData>()
    vi.mocked(updateProject)
      .mockReturnValueOnce(promise)
      .mockResolvedValueOnce({
        owner: 'alice',
        name: 'lesson',
        visibility: Visibility.Public,
        revision: 3
      } as ProjectRecordData)
    project.setPrompt('draft A')
    await nextTick()
    const saving = editing.flushSaving()
    await vi.waitFor(() => expect(updateProject).toHaveBeenCalledOnce())
    project.setPrompt('draft B')
    const dialog = openPublishDialog(editor)
    await dialog.submit('Explain the landing step')
    expect(createProjectRelease).not.toHaveBeenCalled()
    finishAutosave({ owner: 'alice', name: 'lesson', visibility: Visibility.Public, revision: 2 } as ProjectRecordData)
    await saving
    await vi.waitFor(() => expect(dialog.resolved()).toHaveLength(1))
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
  })

  it('retains a failed draft and only creates a release after saving it publicly', async () => {
    const { project, editing, editor } = setup(Visibility.Private)
    project.setPrompt('unpublished draft')
    vi.mocked(updateProject).mockRejectedValueOnce(new Error('offline'))
    const dialog = openPublishDialog(editor)
    await dialog.submit('New instructions')
    await vi.waitFor(() => expect(editing.saving?.error).toEqual(new Error('offline')))
    expect(dialog.resolved()).toBeUndefined()
    expect(createProjectRelease).not.toHaveBeenCalled()
    expect(editing.dirty).toBe(true)
    expect(editing.saving?.error).not.toBeNull()
    vi.mocked(updateProject).mockResolvedValueOnce({
      owner: 'alice',
      name: 'lesson',
      visibility: Visibility.Private,
      revision: 2
    } as ProjectRecordData)
    vi.mocked(updateProject).mockResolvedValueOnce({ visibility: Visibility.Public, revision: 3 } as ProjectRecordData)
    await dialog.submit('New instructions')
    await vi.waitFor(() => expect(dialog.resolved()).toHaveLength(1))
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
  })

  it('retains a failed cover edit, retries it with pending files and undoes it independently', async () => {
    const { project, editing, history, editor } = setup(Visibility.Private)
    const oldThumbnail = cloud.createFileWithUniversalUrl('kodo://bucket/old.png')
    const thumbnail = cloud.createFileWithUniversalUrl('kodo://bucket/new.webp')
    project.setThumbnail(oldThumbnail)
    project.setPrompt('Unfinished edits')
    const editedFiles = project.export().files
    vi.mocked(updateProject).mockRejectedValueOnce(new Error('offline'))
    const dialog = mountDialog(editor, LessonProjectThumbnailModal).getComponent(LessonProjectThumbnailModal)
    const uploader = dialog.getComponent(ThumbnailUploader)
    expect(uploader.props('thumbnail')).toBe(oldThumbnail)
    uploader.vm.$emit('update:thumbnail', thumbnail)
    await dialog.get('form').trigger('submit')
    await flushPromises()
    expect(dialog.emitted('resolved')).toBeUndefined()
    expect(project.thumbnail).toBe(thumbnail)
    expect(editor.cloudRecord.data.revision).toBe(1)
    expect(editing.dirty).toBe(true)
    vi.mocked(updateProject).mockResolvedValueOnce({
      owner: 'alice',
      name: 'lesson',
      revision: 2,
      thumbnail: 'kodo://bucket/new.webp'
    } as ProjectRecordData)
    await dialog.get('form').trigger('submit')
    await vi.waitFor(() => expect(dialog.emitted('resolved')).toHaveLength(1))
    expect(vi.mocked(updateProject).mock.lastCall?.[2]).toMatchObject({
      thumbnail: 'kodo://bucket/new.webp',
      expectedRevision: 1,
      files: { 'prompt.md': expect.stringContaining('Unfinished') }
    })
    expect(editor.cloudRecord.data.revision).toBe(2)
    expect(editing.dirty).toBe(false)
    await history.undo()
    expect(project.thumbnail).toBe(oldThumbnail)
    expect(project.export().files).toBe(editedFiles)
    expect(history.getUndoAction()).toBeNull()
    expect(editing.dirty).toBe(true)
    vi.mocked(updateProject).mockResolvedValueOnce({ revision: 3 } as ProjectRecordData)
    const reopened = mountDialog(editor, LessonProjectThumbnailModal).getComponent(LessonProjectThumbnailModal)
    reopened.getComponent(ThumbnailUploader).vm.$emit('update:thumbnail', null)
    await reopened.get('form').trigger('submit')
    await vi.waitFor(() => expect(reopened.emitted('resolved')).toHaveLength(1))
    expect(project.thumbnail).toBeNull()
    expect(vi.mocked(updateProject).mock.lastCall?.[2]).toMatchObject({ thumbnail: '', expectedRevision: 2 })
  })

  it('saves an XBP that only changes metadata and reopens the draft via the cloud adapter', async () => {
    const { project, editing, editor, history } = setup(Visibility.Private)
    const reopened = new GuidedLessonProject(new FS())
    onTestFinished(() => reopened.dispose())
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
    const files = project.export().files
    const metadata = {
      ...project.export().metadata,
      displayName: 'Imported',
      description: 'Summary',
      instructions: 'Try it',
      aiDescription: 'AI summary',
      aiDescriptionHash: 'source'
    }
    const file = await xbpHelpers.save({ metadata, files })
    expect(editing.saving).toBeNull()
    await replaceProjectFromXbp(editor, file)
    expect(project.export().files).toBe(files)
    await editing.flushSaving()
    expect(updateProject).toHaveBeenCalledOnce()
    expect(editing.dirty).toBe(false)
    const loaded = await cloudStorage.open('alice', 'lesson')
    await reopened.load(await loaded.read())
    expect(loaded.data).toMatchObject({ revision: 2, owner: 'alice', name: 'lesson' })
    expect(reopened.export().metadata).toEqual(metadata)
    expect(reopened.export().metadata).not.toHaveProperty('revision')
    await history.undo()
    expect(project.displayName).toBe('Lesson')
    expect(project.aiDescription).toBe('')
    expect(project.aiDescriptionHash).toBe('')
    await editing.flushSaving()
    expect(record.revision).toBe(3)
    expect(record.displayName).toBe('Lesson')
    expect(record.files['builder-ai-description.md']).toBeUndefined()
  })

  it.each([undefined, ''])('keeps the cloud title when an imported XBP title is %j', async (displayName) => {
    const { project, editing, editor } = setup(Visibility.Private)
    project.setDescription('Old')
    project.setAIDescription('Old', 'hash')
    // Build the archive directly so an omitted title stays distinct from an empty one.
    const encoder = new TextEncoder()
    const bytes = await zip({
      'builder-meta.json': encoder.encode(JSON.stringify({ type: project.type, displayName })),
      'index.json': encoder.encode(JSON.stringify({ entrypoint: project.entrypoint })),
      'prompt.md': encoder.encode(project.prompt)
    })
    const file = new File([bytes], 'lesson.xbp')
    await replaceProjectFromXbp(editor, file)
    expect(project.export().metadata).toMatchObject({
      displayName: 'Lesson',
      description: '',
      aiDescription: '',
      aiDescriptionHash: ''
    })
    vi.mocked(updateProject).mockResolvedValueOnce({ revision: 2 } as ProjectRecordData)
    await editing.flushSaving()
    expect(updateProject).toHaveBeenCalledWith(
      'alice',
      'lesson',
      expect.objectContaining({ displayName: 'Lesson', expectedRevision: 1 })
    )
  })

  it('saves a title after an in-flight file save and publishes the resulting revision', async () => {
    const { project, editing, editor } = setup(Visibility.Public)
    const title = mount(LessonEditorStateProvider, {
      props: { state: editor },
      slots: { default: EditorProjectDisplayName },
      global: { directives: { radar: {} } }
    })
    onTestFinished(() => title.unmount())
    const saved = {
      owner: 'alice',
      name: 'lesson',
      visibility: Visibility.Public,
      releaseCount: 0,
      revision: 2
    } as ProjectRecordData
    const { promise, resolve: finishSave } = deferred<ProjectRecordData>()
    vi.mocked(updateProject)
      .mockReturnValueOnce(promise)
      .mockResolvedValueOnce({ ...saved, displayName: 'Landing', revision: 3 })
    project.setPrompt('Ready to land')
    await nextTick()
    const saving = editing.flushSaving()
    await vi.waitFor(() => expect(updateProject).toHaveBeenCalledOnce())
    await title.get('[role="button"]').trigger('click')
    await title.get('input').setValue('Landing')
    await title.get('form').trigger('submit')
    const dialog = openPublishDialog(editor)
    await dialog.submit('Updated lesson')
    expect(updateProject).toHaveBeenCalledOnce()
    expect(createProjectRelease).not.toHaveBeenCalled()
    finishSave(saved)
    await saving
    await vi.waitFor(() => expect(dialog.resolved()).toHaveLength(1))
    expect(updateProject).toHaveBeenCalledTimes(2)
    expect(vi.mocked(updateProject).mock.lastCall?.[2]).toMatchObject({ displayName: 'Landing', expectedRevision: 2 })
    expect(project.displayName).toBe('Landing')
    expect(title.text()).toContain('Landing')
    expect(createProjectRelease).toHaveBeenCalledWith(
      'alice',
      'lesson',
      expect.objectContaining({ expectedProjectRevision: 3 }),
      expect.any(AbortSignal)
    )
    expect(editing.dirty).toBe(false)
  })

  it('retries unpublishing without flushing edits and autosaves them privately at the new revision', async () => {
    vi.useFakeTimers()
    const { project, editing, editor } = setup(Visibility.Public)
    project.setPrompt('Work in progress')
    vi.mocked(updateProject)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ visibility: Visibility.Private, revision: 2, releaseCount: 4 } as ProjectRecordData)
      .mockResolvedValueOnce({ visibility: Visibility.Private, revision: 3, releaseCount: 4 } as ProjectRecordData)

    await expect(unpublishProject(editor.cloudRecord)).rejects.toThrow('offline')
    expect(updateProject).toHaveBeenCalledExactlyOnceWith('alice', 'lesson', {
      visibility: Visibility.Private,
      expectedRevision: 1
    })
    expect(editor.cloudRecord.data).toMatchObject({ visibility: Visibility.Public, revision: 1 })
    expect(editing.dirty).toBe(true)

    await unpublishProject(editor.cloudRecord)
    expect(updateProject).toHaveBeenCalledTimes(2)
    expect(updateProject).toHaveBeenLastCalledWith('alice', 'lesson', {
      visibility: Visibility.Private,
      expectedRevision: 1
    })
    expect(editor.cloudRecord.data).toMatchObject({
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
  })

  it('stops cloud writes when a concurrent edit prevents the first release', async () => {
    const { editor } = setup(Visibility.Private)
    vi.mocked(updateProject).mockResolvedValueOnce({
      owner: 'alice',
      name: 'lesson',
      visibility: Visibility.Public,
      revision: 2,
      releaseCount: 0
    } as ProjectRecordData)
    const stale = new ApiException(ApiExceptionCode.errorProjectStateMismatch, 'stale revision', {
      req: new Request('https://example.test/projects/alice/lesson/releases')
    })
    vi.mocked(createProjectRelease).mockRejectedValueOnce(stale)
    const dialog = openPublishDialog(editor)
    await dialog.submit('First release')
    await vi.waitFor(() => expect(editor.cloudRecord.conflict).toBe(stale))
    expect(dialog.resolved()).toBeUndefined()
    await expect(unpublishProject(editor.cloudRecord)).rejects.toBe(stale)
    expect(updateProject).toHaveBeenCalledOnce()
    expect(editor.cloudRecord.data).toMatchObject({
      revision: 2,
      releaseCount: 0,
      visibility: Visibility.Public
    })
  })

  it('rejects invalid imports and keeps a valid imported draft for retry after save failure', async () => {
    const { project, editing, editor, history } = setup(Visibility.Public, 3)
    project.setPrompt('Unsaved work')
    project.setDisplayName('Original')
    project.setDescription('Original summary')
    const info = { ...defaultProjectMetadata, type: ProjectType.GuidedLesson, displayName: 'Imported' }
    const validFiles = {
      'index.json': fromConfig('index.json', { entrypoint: '/' }),
      'prompt.md': fromText('prompt.md', 'Imported prompt')
    }
    const wrongType = await xbpHelpers.save({
      metadata: { ...info, type: ProjectType.PlaygroundLesson },
      files: validFiles
    })
    await expect(replaceProjectFromXbp(editor, wrongType)).rejects.toThrow('same project type')
    await history.doAction({ name: { en: 'Edit', zh: '编辑' } }, () => project.setPrompt('Later'))
    await history.undo()
    expect(history.getRedoAction()).not.toBeNull()
    const incomplete = await xbpHelpers.save({ metadata: info, files: { 'index.json': validFiles['index.json'] } })
    await expect(replaceProjectFromXbp(editor, incomplete)).rejects.toThrow('prompt.md')
    // The import passed validation and started loading, so it already replaced the redo branch.
    expect(history.getUndoAction()).not.toBeNull()
    expect(history.getRedoAction()).toBeNull()
    expect(updateProject).not.toHaveBeenCalled()

    const file = await xbpHelpers.save({ metadata: info, files: validFiles })
    expect(project.prompt).toBe('Unsaved work')
    await replaceProjectFromXbp(editor, file)
    expect(updateProject).not.toHaveBeenCalled()
    vi.mocked(updateProject).mockRejectedValueOnce(new Error('Server rejected the update'))
    await nextTick()
    await expect(editing.flushSaving()).rejects.toThrow('Server rejected')
    expect(project.export().metadata).toMatchObject({ displayName: 'Imported', description: '' })
    expect(editor.cloudRecord.data).toMatchObject({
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
    } as ProjectRecordData)
    await nextTick()
    await editing.flushSaving()
    expect(vi.mocked(updateProject).mock.lastCall?.[2]).toMatchObject({
      displayName: 'Imported',
      files: { 'prompt.md': expect.stringContaining('Imported') }
    })
  })

  it('records a Playground import in the existing file history', async () => {
    const project = new PlaygroundLessonProject(new FS())
    const scope = effectScope()
    try {
      const files = createStarterLessonFiles({ 'assets/index.json': fromConfig('index.json', {}) })
      await project.load({ metadata: project.export().metadata, files })
      const originalCode = project.lessonCode
      const { editing, cloudRecord } = openDraft(project, scope)
      const editor = new LessonEditorState(project, editing, cloudRecord, () => null)
      const { history } = editing
      const editedCode = 'onStart => { showMessage "Edited" }'
      const importedCode = 'onStart => { showMessage "Imported" }'
      await history.doAction({ name: { en: 'Edit code', zh: '编辑代码' } }, async () => {
        project.setLessonCode(editedCode)
      })
      const file = await xbpHelpers.save({
        metadata: { ...defaultProjectMetadata, type: ProjectType.PlaygroundLesson, displayName: 'Lesson' },
        files: { ...files, 'main_lesson.gox': fromText('main_lesson.gox', importedCode) }
      })

      await replaceProjectFromXbp(editor, file)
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
