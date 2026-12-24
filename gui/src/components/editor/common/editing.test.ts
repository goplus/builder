import { createEditorFlush } from '@/components/editor/common/flush'
import { mockRecord } from '@/models/common/cloud-test'
import { ref, type WatchSource } from 'vue'
import { afterEach, beforeEach, describe, expect, vi, it } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { timeout } from '@/utils/utils'
import { Cancelled } from '@/utils/exception'
import { ProgressReporter } from '@/utils/progress'
import { ApiException, ApiExceptionCode } from '@/apis/common/exception'
import { ProjectType, Visibility } from '@/apis/project'
import { mockFile, MockProject } from '@/models/common/test'
import type { CloudProjectData } from '@/models/common/cloud'
import type { CachedDraft } from '@/models/common/local'
import { projectMetadata, type IProject } from '@/models/project'
import { GameProject } from '@/models/game/project'
import { GuidedLessonProject } from '@/models/guided-lesson/project'
import { PlaygroundLessonProject } from '@/models/playground-lesson/project'
import { makeSignedInMock, makeSignedInUser, makeSignedInUserQuery } from '@/stores/user/test'
import {
  CloudEditing,
  SavingState,
  EditingMode,
  type CloudHelpers,
  type ILocalCache,
  type UIHelpersForLoadingProject
} from './editing'
import { History } from './history'

function makeFiles() {
  return {
    'file1.txt': mockFile('file1.txt'),
    'file2.txt': mockFile('file2.txt'),
    'file3.txt': mockFile('file3.txt')
  }
}

function makeProject() {
  return new MockProject(makeFiles())
}

function makeCloudSerialized(owner: string, name: string, revision = 1): CloudProjectData {
  return {
    record: mockRecord({ owner, name, revision }),
    project: {
      metadata: projectMetadata(ProjectType.Game, { displayName: name }),
      files: { 'main.spx': mockFile('main.spx') }
    }
  }
}
function makeLocalSerialized(owner: string, name: string, revision?: number): CachedDraft {
  return { project: makeCloudSerialized(owner, name).project, record: { owner, name, revision } }
}

function makeCloudHelpers(): CloudHelpers {
  return {
    load: vi.fn().mockResolvedValue(makeCloudSerialized('owner', 'project')),
    save: vi.fn().mockImplementation(async (_, record) => mockRecord(record))
  }
}

function makeLocalCache(data: CachedDraft | null = null): ILocalCache {
  return {
    load: vi.fn().mockImplementation(() => Promise.resolve(data)),
    save: vi.fn().mockImplementation(async (serialized) => {
      data = serialized
    }),
    clear: vi.fn().mockImplementation(async () => {
      data = null
    })
  }
}

function makeUIHelpers(overrides?: Partial<UIHelpersForLoadingProject>): UIHelpersForLoadingProject {
  return {
    confirmOpenTargetWithAnotherInCache: vi.fn().mockResolvedValue(true),
    confirmDiscardStaleCache: vi.fn().mockResolvedValue(true),
    openProject: vi.fn(),
    ...overrides
  }
}

function makeEditing({
  project = makeProject(),
  cloudData = makeCloudSerialized('owner', 'project'),
  isOnline = () => true,
  cloudHelpers = makeCloudHelpers(),
  localCacheHelper = makeLocalCache(),
  uiHelpers = makeUIHelpers(),
  userQuery = makeSignedInUserQuery(makeSignedInUser(cloudData?.record.owner ?? null))
}: Partial<{
  project: IProject
  cloudData: CloudProjectData | null
  isOnline: WatchSource<boolean>
  cloudHelpers: CloudHelpers
  localCacheHelper: ILocalCache
  uiHelpers: UIHelpersForLoadingProject
  userQuery: ReturnType<typeof makeSignedInUserQuery>
}>) {
  return new CloudEditing(
    project,
    cloudHelpers,
    localCacheHelper,
    isOnline,
    makeSignedInMock(userQuery),
    uiHelpers,
    cloudData
  )
}

describe('Editing', () => {
  const autoSaveToCloudDelay = 1500 + 1 // 1.5s + 1ms
  const retryAutoSaveToCloudDelay = 5000 + 1 // 5s + 1ms
  const autoSaveToLocalCacheDelay = 1000 + 1 // 1s + 1ms

  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it.each([GuidedLessonProject, PlaygroundLessonProject])('autosaves lesson model %s', async (Model) => {
    const project = new Model()
    const localCacheHelper = makeLocalCache()
    const cloudHelpers = makeCloudHelpers()
    const editing = makeEditing({ project, localCacheHelper, cloudHelpers })
    editing.startEditing()
    if (project.type === ProjectType.GuidedLesson) project.setPrompt('Updated prompt')
    else project.setLessonCode('onStart => {}')
    await flushPromises()
    expect(editing.dirty).toBe(true)
    await vi.advanceTimersByTimeAsync(autoSaveToCloudDelay)
    const expected = expect.objectContaining({
      metadata: expect.objectContaining({ type: project.type }),
      files: project.exportFiles()
    })
    expect(localCacheHelper.save).toHaveBeenCalledWith(
      expect.objectContaining({ project: expected }),
      expect.any(AbortSignal)
    )
    expect(cloudHelpers.save).toHaveBeenCalledWith(expected, expect.anything(), expect.any(AbortSignal))
    expect(editing.record?.id).toBe('project-id')
    expect(editing.dirty).toBe(false)
    editing.dispose()
    project.dispose()
  })

  it('does not dirty a game when binding the viewer, and saves one automatic cover without a history step', async () => {
    const project = new GameProject()
    const original = mockFile('old.png')
    const updated = mockFile('new.png')
    project.setThumbnail(original)
    const cloudHelpers = makeCloudHelpers()
    const editing = makeEditing({ project, cloudHelpers })
    editing.startEditing()
    const history = new History(project, editing.mutex)
    const take = vi.fn(async () => updated)
    const unbind = project.bindScreenshotTaker(take)
    await vi.advanceTimersByTimeAsync(2500)
    expect(editing.dirty).toBe(false)
    expect(take).not.toHaveBeenCalled()
    expect(cloudHelpers.save).not.toHaveBeenCalled()
    unbind()
    project.bindScreenshotTaker(take)
    await history.doAction({ name: { en: 'Edit', zh: '编辑' } }, () => project.stage.setCode('println "changed"'))
    await createEditorFlush(editing, () => project.flushThumbnail()).flushSaving()
    expect(project.thumbnail).toBe(updated)
    await vi.advanceTimersByTimeAsync(5000)
    expect(take).toHaveBeenCalledOnce()
    expect(cloudHelpers.save).toHaveBeenCalledOnce()
    expect(vi.mocked(cloudHelpers.save).mock.lastCall?.[0].metadata.thumbnail).toBe(updated)
    expect(editing.dirty).toBe(false)
    await history.undo()
    await vi.advanceTimersByTimeAsync(2000)
    expect(project.thumbnail).toBe(original)
    expect(history.getUndoAction()).toBeNull()
    expect(editing.dirty).toBe(false)
    editing.dispose()
    project.dispose()
  })

  it('shares an in-flight capture for a missing cover and leaves the finished cover alone', async () => {
    const project = new GameProject()
    const cloudHelpers = makeCloudHelpers()
    const editing = makeEditing({ project, cloudHelpers })
    editing.startEditing()
    const editor = createEditorFlush(editing, () => project.flushThumbnail())
    const cover = mockFile('cover.png')
    let finish!: () => void
    const pending = new Promise<void>((resolve) => (finish = resolve))
    const take = vi.fn(async () => {
      await pending
      return cover
    })
    project.bindScreenshotTaker(take)
    const first = editor.flushEdits()
    const second = editor.flushEdits()
    await vi.advanceTimersByTimeAsync(0)
    expect(take).toHaveBeenCalledOnce()
    finish()
    await Promise.all([first, second])
    expect(project.thumbnail).toBe(cover)
    expect(editing.dirty).toBe(true)
    expect(cloudHelpers.save).not.toHaveBeenCalled()
    await editor.flushSaving()
    expect(take).toHaveBeenCalledOnce()
    expect(cloudHelpers.save).toHaveBeenCalledOnce()
    editing.dispose()
    project.dispose()
  })

  it('saves edits without a viewer or when a missing cover cannot be generated', async () => {
    const project = new GameProject()
    const cloudHelpers = makeCloudHelpers()
    const editing = makeEditing({ project, cloudHelpers })
    editing.startEditing()
    const editor = createEditorFlush(editing, () => project.flushThumbnail())
    project.setDisplayName('Without viewer')
    await editor.flushSaving()
    expect(cloudHelpers.save).toHaveBeenCalledOnce()
    const take = vi.fn().mockRejectedValue(new Error('No screenshot available'))
    project.bindScreenshotTaker(take)
    project.setDisplayName('Unavailable cover')
    await editor.flushSaving()
    expect(take).toHaveBeenCalledOnce()
    expect(cloudHelpers.save).toHaveBeenCalledTimes(2)
    expect(vi.mocked(cloudHelpers.save).mock.lastCall?.[0].metadata).toMatchObject({
      displayName: 'Unavailable cover',
      thumbnail: null
    })
    expect(editing.dirty).toBe(false)
    editing.dispose()
    project.dispose()
  })

  it('autosaves while the editor waits for a screenshot, then saves the cover', async () => {
    const project = new GameProject()
    const cloudHelpers = makeCloudHelpers()
    const editing = makeEditing({ project, cloudHelpers })
    editing.startEditing()
    const editor = createEditorFlush(editing, () => project.flushThumbnail())
    const cover = mockFile('cover.png')
    let finish!: () => void
    const pending = new Promise<void>((resolve) => (finish = resolve))
    const capture = vi.fn(async () => {
      await pending
      return cover
    })
    project.bindScreenshotTaker(capture)
    project.stage.setCode('println "edit"')
    const saving = editor.flushSaving()
    await vi.advanceTimersByTimeAsync(0)
    expect(capture).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(1500)
    const save = vi.mocked(cloudHelpers.save)
    expect(save).toHaveBeenCalledOnce()
    expect(save.mock.calls[0][0].metadata.thumbnail).toBeNull()
    expect(editing.dirty).toBe(false)
    finish()
    await saving
    expect(save).toHaveBeenCalledTimes(2)
    expect(save.mock.calls[1][0].metadata.thumbnail).toBe(cover)
    expect(editing.dirty).toBe(false)
    editing.dispose()
    project.dispose()
  })

  it('observes metadata-only edits immediately and never repeats a flushed save', async () => {
    const project = new GameProject()
    const cloudHelpers = makeCloudHelpers()
    const editing = makeEditing({ project, cloudHelpers })
    editing.startEditing()
    const files = project.exportFiles()
    project.setDisplayName('Metadata only')
    expect(editing.dirty).toBe(true)
    await editing.flushSaving()
    expect(editing.dirty).toBe(false)
    expect(project.exportFiles()).toBe(files)
    expect(vi.mocked(cloudHelpers.save).mock.lastCall?.[0].metadata.displayName).toBe('Metadata only')
    editing.applyWriteMetadata({ revision: 2, name: 'new-name', visibility: Visibility.Public, releaseCount: 1 })
    await vi.advanceTimersByTimeAsync(10000)
    expect(cloudHelpers.save).toHaveBeenCalledOnce()
    expect(editing.dirty).toBe(false)
    project.setDescription('Changed again')
    await vi.advanceTimersByTimeAsync(1600)
    expect(cloudHelpers.save).toHaveBeenCalledTimes(2)
    const [serialized, target] = vi.mocked(cloudHelpers.save).mock.lastCall!
    expect(serialized.metadata.description).toBe('Changed again')
    expect(serialized.metadata).not.toHaveProperty('revision')
    expect(target).toMatchObject({
      name: 'new-name',
      revision: 2,
      visibility: Visibility.Public
    })
    editing.dispose()
    project.dispose()
  })

  it('keeps B dirty until a second write commits against the revision returned for A', async () => {
    const project = new GameProject()
    const cloudHelpers = makeCloudHelpers()
    const editing = makeEditing({ project, cloudHelpers, cloudData: makeCloudSerialized('owner', 'name', 5) })
    editing.startEditing()
    let finishA!: () => void
    let finishB!: () => void
    vi.mocked(cloudHelpers.save)
      .mockImplementationOnce(async () => {
        await new Promise<void>((resolve) => (finishA = resolve))
        return mockRecord({ revision: 6 })
      })
      .mockImplementationOnce(async () => {
        await new Promise<void>((resolve) => (finishB = resolve))
        return mockRecord({ revision: 7 })
      })
    project.setDisplayName('A')
    await vi.advanceTimersByTimeAsync(1600)
    expect(cloudHelpers.save).toHaveBeenCalledOnce()
    const cover = mockFile('new.png')
    project.setMetadata({ displayName: 'B', thumbnail: cover, aiDescription: 'summary', aiDescriptionHash: 'hash' })
    const flushed = vi.fn()
    const wait = editing.flushSaving().then(flushed)
    finishA()
    await flushPromises()
    expect(project.displayName).toBe('B')
    expect(editing.record?.revision).toBe(6)
    expect(project.thumbnail).toBe(cover)
    expect(editing.dirty).toBe(true)
    expect(flushed).not.toHaveBeenCalled()
    const inputs = vi
      .mocked(cloudHelpers.save)
      .mock.calls.map(([data, target]) => ({ ...data.metadata, revision: target.revision }))
    expect(inputs).toMatchObject([
      { displayName: 'A', revision: 5 },
      { displayName: 'B', revision: 6, thumbnail: cover, aiDescription: 'summary', aiDescriptionHash: 'hash' }
    ])
    finishB()
    await wait
    expect(editing.record?.revision).toBe(7)
    expect(editing.dirty).toBe(false)
    await vi.advanceTimersByTimeAsync(10000)
    expect(cloudHelpers.save).toHaveBeenCalledTimes(2)
    editing.dispose()
    project.dispose()
  })

  it('waits for the whole action while another tab with the same identity can save independently', async () => {
    const first = new GuidedLessonProject()
    const second = new GuidedLessonProject()
    const cloudHelpers = makeCloudHelpers()
    const a = makeEditing({ project: first, cloudHelpers })
    const b = makeEditing({ project: second, cloudHelpers })
    a.startEditing()
    b.startEditing()
    let finish!: () => void
    const pending = new Promise<void>((resolve) => (finish = resolve))
    const history = new History(first, a.mutex)
    const edit = history.doAction({ name: { en: 'Edit', zh: '编辑' } }, async () => {
      first.setPrompt('In progress')
      await pending
      first.setMetadata({ displayName: 'Final' })
    })
    const flush = a.flushSaving()
    second.setMetadata({ displayName: 'Other tab' })
    await b.flushSaving()
    expect(cloudHelpers.save).toHaveBeenCalledOnce()
    expect(vi.mocked(cloudHelpers.save).mock.lastCall?.[0].metadata.displayName).toBe('Other tab')
    expect(b.mutex).not.toBe(a.mutex)
    finish()
    await Promise.all([edit, flush])
    expect(cloudHelpers.save).toHaveBeenCalledTimes(2)
    expect(vi.mocked(cloudHelpers.save).mock.lastCall?.[0].metadata.displayName).toBe('Final')
    a.dispose()
    b.dispose()
    first.dispose()
    second.dispose()
  })

  it('rejects a flush that cannot save instead of allowing publication to continue', async () => {
    const editing = makeEditing({
      project: makeProject(),
      userQuery: makeSignedInUserQuery(makeSignedInUser('viewer'))
    })
    await expect(editing.flushSaving()).rejects.toBeInstanceOf(Cancelled)
    editing.startEditing()
    editing.project.setMetadata({ displayName: 'effect-free' })
    await expect(editing.flushSaving()).rejects.toBeInstanceOf(Cancelled)
    expect(editing.dirty).toBe(true)
    expect(editing.saving).toBeNull()
    editing.dispose()
    await expect(editing.flushSaving()).rejects.toBeInstanceOf(Cancelled)
  })

  it('should do auto-save correctly', async () => {
    const cloudHelpers = makeCloudHelpers()
    vi.mocked(cloudHelpers.save).mockImplementation((_, record, signal?: AbortSignal) =>
      timeout(500, signal).then(() => mockRecord(record))
    )
    const localCacheHelper = makeLocalCache()
    vi.mocked(localCacheHelper.save).mockImplementation((_serialized: CachedDraft, signal?: AbortSignal) =>
      timeout(100, signal)
    )
    const project = makeProject()
    const editing = makeEditing({ project, localCacheHelper, cloudHelpers })
    editing.startEditing()

    expect(editing.mode).toBe(EditingMode.AutoSave)
    expect(editing.dirty).toBe(false)
    expect(editing.saving).toBeNull()

    project.setFile('file1.txt', mockFile('file1.txt updated'))
    await flushPromises()
    expect(editing.dirty).toBe(true)
    expect(editing.saving?.state).toBe(SavingState.Pending)

    vi.advanceTimersByTime(autoSaveToLocalCacheDelay)
    await flushPromises()
    expect(localCacheHelper.save).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(autoSaveToCloudDelay - autoSaveToLocalCacheDelay + 1)
    await flushPromises()
    expect(cloudHelpers.save).toHaveBeenCalledTimes(1)
    expect(editing.saving?.state).toBe(SavingState.InProgress)

    vi.advanceTimersByTime(500)
    await flushPromises()
    expect(editing.dirty).toBe(false)
    expect(editing.saving?.state).toBe(SavingState.Completed)
    expect(localCacheHelper.clear).toHaveBeenCalledTimes(1)
  })

  // https://github.com/goplus/builder/pull/794#discussion_r1728120369
  it('should handle failed auto-save-to-cloud correctly', async () => {
    const project = makeProject()
    const cloudHelpers = makeCloudHelpers()
    vi.mocked(cloudHelpers.save)
      .mockRejectedValueOnce(new Error('Cloud save failed'))
      .mockRejectedValueOnce(new Error('Cloud save failed again'))
      .mockResolvedValue(mockRecord())
    const editing = makeEditing({ project, cloudHelpers })
    editing.startEditing()

    project.setFile('file1.txt', mockFile('file1.txt updated'))
    await flushPromises()

    vi.advanceTimersByTime(autoSaveToCloudDelay)
    await flushPromises()
    expect(cloudHelpers.save).toHaveBeenCalledTimes(1)
    expect(editing.saving?.state).toBe(SavingState.Failed)
    expect(editing.saving?.error).toBeInstanceOf(Error)

    vi.advanceTimersByTime(retryAutoSaveToCloudDelay)
    await flushPromises()
    expect(cloudHelpers.save).toHaveBeenCalledTimes(2)
    expect(editing.saving?.state).toBe(SavingState.Failed)

    vi.advanceTimersByTime(retryAutoSaveToCloudDelay)
    await flushPromises()
    expect(cloudHelpers.save).toHaveBeenCalledTimes(3)
    expect(editing.dirty).toBe(false)
    expect(editing.saving?.state).toBe(SavingState.Completed)
  })

  it('should reuse an in-progress save when flushing', async () => {
    const project = makeProject()
    const cloudHelpers = makeCloudHelpers()
    vi.mocked(cloudHelpers.save).mockImplementation((_, record, signal?: AbortSignal) =>
      timeout(500, signal).then(() => mockRecord(record))
    )
    const editing = makeEditing({ project, cloudHelpers })
    editing.startEditing()

    project.setFile('file1.txt', mockFile('file1.txt updated'))
    await flushPromises()
    vi.advanceTimersByTime(autoSaveToCloudDelay)
    await flushPromises()

    const flushPromise = editing.flushSaving()
    expect(cloudHelpers.save).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(500)
    await expect(flushPromise).resolves.toBeUndefined()
    expect(cloudHelpers.save).toHaveBeenCalledTimes(1)
  })

  it('should retry a failed save when flushing', async () => {
    const project = makeProject()
    const cloudHelpers = makeCloudHelpers()
    vi.mocked(cloudHelpers.save).mockRejectedValueOnce(new Error('Cloud save failed')).mockResolvedValue(mockRecord())
    const editing = makeEditing({ project, cloudHelpers })
    editing.startEditing()

    project.setFile('file1.txt', mockFile('file1.txt updated'))
    await flushPromises()
    vi.advanceTimersByTime(autoSaveToCloudDelay)
    await flushPromises()
    expect(editing.saving?.state).toBe(SavingState.Failed)

    await expect(editing.flushSaving()).resolves.toBeUndefined()
    expect(cloudHelpers.save).toHaveBeenCalledTimes(2)
    expect(editing.saving?.state).toBe(SavingState.Completed)
    expect(editing.dirty).toBe(false)
    await vi.advanceTimersByTimeAsync(retryAutoSaveToCloudDelay)
    expect(cloudHelpers.save).toHaveBeenCalledTimes(2)
  })

  it('should stop retrying after it is disposed following a failed save', async () => {
    const project = makeProject()
    const cloudHelpers = makeCloudHelpers()
    vi.mocked(cloudHelpers.save).mockRejectedValue(new Error('Cloud save failed'))
    const editing = makeEditing({ project, cloudHelpers })
    editing.startEditing()

    project.setFile('file1.txt', mockFile('file1.txt updated'))
    await flushPromises()
    vi.advanceTimersByTime(autoSaveToCloudDelay)
    await flushPromises()
    expect(editing.saving?.state).toBe(SavingState.Failed)

    editing.dispose()
    vi.advanceTimersByTime(retryAutoSaveToCloudDelay)
    await flushPromises()
    expect(cloudHelpers.save).toHaveBeenCalledTimes(1)
  })

  it('ignores a dispatched save that returns after the session has closed', async () => {
    const project = makeProject()
    const cloudHelpers = makeCloudHelpers()
    let finish!: () => void
    vi.mocked(cloudHelpers.save).mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => (finish = resolve))
      return mockRecord({ revision: 2 })
    })
    const editing = makeEditing({ project, cloudHelpers })
    editing.startEditing()
    project.setMetadata({ displayName: 'Changed' })
    const flush = editing.flushSaving()
    await flushPromises()
    expect(cloudHelpers.save).toHaveBeenCalledOnce()
    editing.dispose()
    finish()
    await expect(flush).rejects.toBeInstanceOf(Cancelled)
    expect(editing.record?.revision).toBe(1)
    expect(editing.dirty).toBe(true)
  })

  it('should cancel pending saving when editing is disposed', async () => {
    const project = makeProject()
    const cloudHelpers = makeCloudHelpers()
    const localCacheHelper = makeLocalCache()
    const editing = makeEditing({ project, localCacheHelper, cloudHelpers })
    editing.startEditing()

    project.setFile('file1.txt', mockFile('file1.txt updated'))
    await flushPromises()

    editing.dispose()
    vi.advanceTimersByTime(autoSaveToCloudDelay)
    await flushPromises()
    expect(localCacheHelper.save).toHaveBeenCalledTimes(0)
    expect(cloudHelpers.save).toHaveBeenCalledTimes(0)
  })

  it('should only save the latest edit when a save is still pending', async () => {
    const project = makeProject()
    const cloudHelpers = makeCloudHelpers()
    const localCacheHelper = makeLocalCache()
    const editing = makeEditing({ project, localCacheHelper, cloudHelpers })
    editing.startEditing()

    project.setFile('file1.txt', mockFile('file1.txt updated'))
    await flushPromises()
    vi.advanceTimersByTime(100)
    project.setFile('file2.txt', mockFile('file2.txt updated'))
    await flushPromises()
    vi.advanceTimersByTime(100)
    project.setFile('file3.txt', mockFile('file3.txt updated'))
    await flushPromises()

    vi.advanceTimersByTime(autoSaveToCloudDelay)
    await flushPromises()
    expect(editing.dirty).toBe(false)
    expect(editing.saving?.state).toBe(SavingState.Completed)
    expect(localCacheHelper.save).toHaveBeenCalledTimes(1)
    expect(cloudHelpers.save).toHaveBeenCalledTimes(1)
  })

  it.each([false, true])('should use the committed revision of a superseded save (cached: %s)', async (cached) => {
    const project = makeProject()
    const cloudHelpers = makeCloudHelpers()
    const localCacheHelper = makeLocalCache()
    let finish!: () => void
    const inFlight = new Promise<void>((resolve) => (finish = resolve))
    vi.mocked(cloudHelpers.save).mockImplementationOnce(async () => {
      await inFlight
      return mockRecord({ revision: 2 })
    })
    const editing = makeEditing({ project, cloudHelpers, localCacheHelper })
    editing.startEditing()
    project.setFile('file1.txt', mockFile())
    await flushPromises()
    vi.advanceTimersByTime(autoSaveToCloudDelay)
    await flushPromises()
    const latestFile = mockFile()
    project.setFile('file1.txt', latestFile)
    await flushPromises()
    if (cached) {
      vi.advanceTimersByTime(autoSaveToLocalCacheDelay)
      await flushPromises()
    }
    expect((await localCacheHelper.load())?.record.revision).toBe(1)
    expect(cloudHelpers.save).toHaveBeenCalledTimes(1)

    finish()
    await flushPromises()
    const draft = await localCacheHelper.load()
    expect(draft?.record.revision).toBe(2)
    expect(draft?.project.files['file1.txt']).toBe(latestFile)
    const confirmDiscardStaleCache = vi.fn().mockResolvedValue(false)
    const reopened = makeEditing({
      cloudData: makeCloudSerialized('owner', 'project', 2),
      cloudHelpers,
      localCacheHelper,
      uiHelpers: makeUIHelpers({ confirmDiscardStaleCache })
    })
    await reopened.loadProject({
      reporter: new ProgressReporter(() => {}),
      signal: new AbortController().signal
    })
    expect(confirmDiscardStaleCache).not.toHaveBeenCalled()
    expect(reopened.dirty).toBe(true)
    await editing.flushSaving()
    expect(vi.mocked(cloudHelpers.save).mock.calls.map(([, record]) => record.revision)).toEqual([1, 2])
    expect(vi.mocked(cloudHelpers.save).mock.lastCall?.[0].files['file1.txt']).toBe(latestFile)
    expect(editing.dirty).toBe(false)
  })

  it('should stop retrying after a revision conflict and keep backing up edits', async () => {
    const project = makeProject()
    const cloudHelpers = makeCloudHelpers()
    const localCacheHelper = makeLocalCache()
    const error = new ApiException(ApiExceptionCode.errorProjectStateMismatch, 'Project state mismatch', {
      req: new Request('https://api.example.com/projects/owner/project', { method: 'PATCH' })
    })
    vi.mocked(cloudHelpers.save).mockRejectedValue(error)
    const editing = makeEditing({ project, cloudHelpers, localCacheHelper })
    editing.startEditing()
    project.setFile('file1.txt', mockFile())
    await flushPromises()
    await expect(editing.flushSaving()).rejects.toBe(error)

    const latestFile = mockFile()
    project.setFile('file1.txt', latestFile)
    await flushPromises()
    vi.advanceTimersByTime(retryAutoSaveToCloudDelay)
    await flushPromises()
    expect(cloudHelpers.save).toHaveBeenCalledTimes(1)
    expect(editing.saving?.state).toBe(SavingState.Failed)
    expect(editing.dirty).toBe(true)
    expect((await localCacheHelper.load())?.project.files['file1.txt']).toBe(latestFile)
  })

  it('should not trigger auto-save for effect-free mode', async () => {
    const project = makeProject()
    const cloudHelpers = makeCloudHelpers()
    const localCacheHelper = makeLocalCache()
    const editing = makeEditing({
      project,
      localCacheHelper,
      cloudHelpers,
      userQuery: makeSignedInUserQuery(makeSignedInUser('different-user')) // Not the owner
    })
    editing.startEditing()

    expect(editing.mode).toBe(EditingMode.EffectFree)
    expect(editing.dirty).toBe(false)
    expect(editing.saving).toBeNull()

    // Make changes to files
    project.setFile('file1.txt', mockFile('file1.txt updated'))
    await flushPromises()

    // Advance time to when auto-save would normally trigger
    vi.advanceTimersByTime(autoSaveToLocalCacheDelay)
    await flushPromises()
    vi.advanceTimersByTime(autoSaveToCloudDelay)
    await flushPromises()

    // Auto-save should not have been triggered
    expect(localCacheHelper.save).toHaveBeenCalledTimes(0)
    expect(cloudHelpers.save).toHaveBeenCalledTimes(0)
    expect(editing.dirty).toBe(true) // Files are dirty, but no saving is triggered
    expect(editing.saving).toBeNull()
  })

  it('should update mode and trigger auto-save when signed-in username changes to owner', async () => {
    const project = makeProject()
    const cloudHelpers = makeCloudHelpers()
    const localCacheHelper = makeLocalCache()
    const userQuery = makeSignedInUserQuery(makeSignedInUser('different-user'))
    const editing = makeEditing({
      project,
      localCacheHelper,
      cloudHelpers,
      userQuery
    })
    editing.startEditing()

    expect(editing.mode).toBe(EditingMode.EffectFree)

    project.setFile('file1.txt', mockFile('file1.txt updated'))
    await flushPromises()
    vi.advanceTimersByTime(autoSaveToCloudDelay)
    await flushPromises()
    expect(cloudHelpers.save).toHaveBeenCalledTimes(0)

    userQuery.data.value = makeSignedInUser('owner')
    await flushPromises()
    expect(editing.mode).toBe(EditingMode.AutoSave)

    vi.advanceTimersByTime(autoSaveToLocalCacheDelay)
    await flushPromises()
    expect(localCacheHelper.save).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(autoSaveToCloudDelay - autoSaveToLocalCacheDelay + 1)
    await flushPromises()
    expect(cloudHelpers.save).toHaveBeenCalledTimes(1)
  })

  it('should not trigger auto-save when mode changes without dirty files', async () => {
    const project = makeProject()
    const cloudHelpers = makeCloudHelpers()
    const localCacheHelper = makeLocalCache()
    const userQuery = makeSignedInUserQuery(makeSignedInUser('different-user'))
    const editing = makeEditing({
      project,
      localCacheHelper,
      cloudHelpers,
      userQuery
    })
    editing.startEditing()

    expect(editing.mode).toBe(EditingMode.EffectFree)

    userQuery.data.value = makeSignedInUser('owner')
    await flushPromises()

    expect(editing.mode).toBe(EditingMode.AutoSave)

    vi.advanceTimersByTime(autoSaveToCloudDelay)
    await flushPromises()
    expect(localCacheHelper.save).toHaveBeenCalledTimes(0)
    expect(cloudHelpers.save).toHaveBeenCalledTimes(0)
    expect(editing.saving).toBeNull()
  })

  it('should wait for online when during auto-save', async () => {
    const project = makeProject()
    const cloudHelpers = makeCloudHelpers()
    vi.mocked(cloudHelpers.save).mockImplementation((_, record, signal?: AbortSignal) =>
      timeout(500, signal).then(() => mockRecord(record))
    )
    const isOnline = ref(false) // Start offline
    const localCacheHelper = makeLocalCache()
    const editing = makeEditing({ project, isOnline, localCacheHelper, cloudHelpers })
    editing.startEditing()

    expect(editing.dirty).toBe(false)
    expect(editing.saving).toBeNull()

    // Make changes to files
    project.setFile('file1.txt', mockFile('file1.txt updated'))
    await flushPromises()
    expect(editing.dirty).toBe(true)
    expect(editing.saving?.state).toBe(SavingState.Pending)

    // Local cache save should happen
    vi.advanceTimersByTime(autoSaveToLocalCacheDelay)
    await flushPromises()
    expect(localCacheHelper.save).toHaveBeenCalledTimes(1)

    // Advance time past cloud save delay, but still offline
    vi.advanceTimersByTime(autoSaveToCloudDelay - autoSaveToLocalCacheDelay + 1)
    await flushPromises()

    // Cloud save should not have been called yet because we're offline
    expect(cloudHelpers.save).toHaveBeenCalledTimes(0)
    expect(editing.dirty).toBe(true)
    expect(editing.saving?.state).toBe(SavingState.Pending)

    // Go online
    isOnline.value = true
    await flushPromises()

    // Now cloud save should be triggered and in progress
    expect(cloudHelpers.save).toHaveBeenCalledTimes(1)
    expect(editing.saving?.state).toBe(SavingState.InProgress)

    // Wait for save to complete
    vi.advanceTimersByTime(500)
    await flushPromises()
    expect(editing.dirty).toBe(false)
    expect(editing.saving?.state).toBe(SavingState.Completed)
  })
})

describe('Editing.loadProject', () => {
  function makeReporter() {
    return new ProgressReporter(() => {})
  }

  it('should load project from cloud when no local cache exists', async () => {
    const cloudData = makeCloudSerialized('alice', 'my-project', 1)
    const localCacheHelper = makeLocalCache()

    const project = makeProject()
    const editing = makeEditing({ cloudData, project, localCacheHelper })

    const ac = new AbortController()
    await editing.loadProject({ reporter: makeReporter(), signal: ac.signal })

    expect(project.load).toHaveBeenCalledWith(cloudData.project, ac.signal)
  })

  it('should load project from cloud and clear local cache when local cache loading fails', async () => {
    const cloudData = makeCloudSerialized('alice', 'my-project', 1)
    const localCacheHelper = makeLocalCache()
    vi.mocked(localCacheHelper.load).mockRejectedValue(new Error('Local cache load failed'))

    const project = makeProject()
    const editing = makeEditing({ cloudData, project, localCacheHelper })

    const ac = new AbortController()
    await editing.loadProject({ reporter: makeReporter(), signal: ac.signal })

    expect(project.load).toHaveBeenCalledWith(cloudData.project, ac.signal)
    expect(localCacheHelper.clear).toHaveBeenCalled()
  })

  it.each([
    { revision: 1, discard: true },
    { revision: 1, discard: false },
    { revision: 4, discard: false },
    { revision: undefined, discard: false }
  ])('should honor the choice to discard a stale draft ($revision, $discard)', async ({ revision, discard }) => {
    const cloudData = makeCloudSerialized('alice', 'my-project', 3)
    const localData = makeLocalSerialized('alice', 'my-project', revision)
    const localCacheHelper = makeLocalCache(localData)

    const project = makeProject()

    const helpers = makeUIHelpers({ confirmDiscardStaleCache: vi.fn().mockResolvedValue(discard) })
    const editing = makeEditing({ cloudData, project, localCacheHelper, uiHelpers: helpers })
    await editing.loadProject({ reporter: makeReporter(), signal: new AbortController().signal })

    expect(project.load).toHaveBeenCalledWith((discard ? cloudData : localData).project, expect.anything())
    expect(helpers.confirmDiscardStaleCache).toHaveBeenCalledOnce()
    expect(localCacheHelper.clear).toHaveBeenCalledTimes(discard ? 1 : 0)
    expect(editing.conflict != null).toBe(!discard)
    if (!discard) {
      const write = vi.fn()
      await expect(editing.writeToCloud(write)).rejects.toBe(editing.conflict)
      expect(write).not.toHaveBeenCalled()
      project.setMetadata({ displayName: 'Continued work' })
      await editing.saveLocalCache(editing.getSignal())
      expect((await localCacheHelper.load())?.record.revision).toBe(revision)
      const reopened = makeEditing({ cloudData, localCacheHelper, uiHelpers: helpers })
      await reopened.loadProject({ reporter: makeReporter(), signal: reopened.getSignal() })
      expect(helpers.confirmDiscardStaleCache).toHaveBeenCalledTimes(2)
      expect(reopened.conflict).not.toBeNull()
      expect(reopened.project.metadata.displayName).toBe('Continued work')
      reopened.dispose()
    }
    editing.dispose()
  })

  it('should clear cache and load from cloud when cache owner mismatches', async () => {
    const cloudData = makeCloudSerialized('alice', 'my-project', 1)
    const localData = makeLocalSerialized('bob', 'my-project', 2)
    const localCacheHelper = makeLocalCache(localData)

    const project = makeProject()
    const editing = makeEditing({ cloudData, project, localCacheHelper })

    await editing.loadProject({ reporter: makeReporter(), signal: new AbortController().signal })

    expect(localCacheHelper.clear).toHaveBeenCalled()
    expect(project.load).toHaveBeenCalledWith(cloudData.project, expect.anything())
  })

  it('should clear cache and load from cloud when cache name mismatches', async () => {
    const cloudData = makeCloudSerialized('alice', 'my-project', 1)
    const localData = makeLocalSerialized('alice', 'other-project', 2)
    const localCacheHelper = makeLocalCache(localData)

    const project = makeProject()

    const helpers = makeUIHelpers()
    vi.mocked(helpers.confirmOpenTargetWithAnotherInCache).mockResolvedValue(true)

    const editing = makeEditing({ cloudData, project, localCacheHelper, uiHelpers: helpers })
    await editing.loadProject({ reporter: makeReporter(), signal: new AbortController().signal })

    expect(helpers.confirmOpenTargetWithAnotherInCache).toHaveBeenCalledWith('my-project', 'other-project')
    expect(localCacheHelper.clear).toHaveBeenCalled()
    expect(project.load).toHaveBeenCalledWith(cloudData.project, expect.anything())
  })

  it('restores cached work for the canonical project name', async () => {
    const cloudData = makeCloudSerialized('alice', 'my-project', 1)
    const localData = makeLocalSerialized('alice', 'my-project', 1)
    const localCacheHelper = makeLocalCache(localData)

    const project = makeProject()

    const helpers = makeUIHelpers()

    const editing = makeEditing({ cloudData, project, localCacheHelper, uiHelpers: helpers })
    await editing.loadProject({ reporter: makeReporter(), signal: new AbortController().signal })

    expect(helpers.confirmOpenTargetWithAnotherInCache).not.toHaveBeenCalled()
    expect(localCacheHelper.clear).not.toHaveBeenCalled()
    expect(project.load).toHaveBeenCalledWith(localData.project, expect.anything())
  })

  it('should open cached project and throw Cancelled when user chooses cached project over target', async () => {
    const cloudData = makeCloudSerialized('alice', 'my-project', 1)
    const localData = makeLocalSerialized('alice', 'cached-project', 2)
    const localCacheHelper = makeLocalCache(localData)

    const project = makeProject()

    const helpers = makeUIHelpers()
    vi.mocked(helpers.confirmOpenTargetWithAnotherInCache).mockResolvedValue(false)

    const editing = makeEditing({ cloudData, project, localCacheHelper, uiHelpers: helpers })
    await expect(
      editing.loadProject({ reporter: makeReporter(), signal: new AbortController().signal })
    ).rejects.toThrow(Cancelled)
    expect(localCacheHelper.clear).not.toHaveBeenCalled()
    expect(helpers.openProject).toHaveBeenCalledWith('alice', 'cached-project')
    expect(project.load).not.toHaveBeenCalled()
  })

  it('should load project when the model starts without owner or name', async () => {
    const cloudData = makeCloudSerialized('alice', 'my-project', 1)
    const project = makeProject()
    const editing = makeEditing({ cloudData, project, userQuery: makeSignedInUserQuery(makeSignedInUser('alice')) })

    await editing.loadProject({ reporter: makeReporter(), signal: new AbortController().signal })

    expect(project.load).toHaveBeenCalledWith(cloudData.project, expect.anything())
    expect(editing.mode).toBe(EditingMode.AutoSave)
  })

  it('uses the canonical owner of a restored project to enable autosave', async () => {
    const cloudData = makeCloudSerialized('alice', 'my-project', 1)
    const localData = makeLocalSerialized('alice', 'my-project', 1)
    const localCacheHelper = makeLocalCache(localData)

    const project = makeProject()
    const editing = makeEditing({
      cloudData,
      project,
      localCacheHelper,
      userQuery: makeSignedInUserQuery(makeSignedInUser('alice'))
    })

    const ac = new AbortController()
    await editing.loadProject({ reporter: makeReporter(), signal: ac.signal })

    expect(localCacheHelper.clear).not.toHaveBeenCalled()
    expect(project.load).toHaveBeenCalledWith(localData.project, expect.anything())
    expect(editing.mode).toBe(EditingMode.AutoSave)
  })

  it('should prefer local cache when cloud and local revisions are equal', async () => {
    const cloudData = makeCloudSerialized('alice', 'my-project', 1)
    const localData = makeLocalSerialized('alice', 'my-project', 1)
    const localCacheHelper = makeLocalCache(localData)

    const project = makeProject()
    const editing = makeEditing({ cloudData, project, localCacheHelper })

    await editing.loadProject({ reporter: makeReporter(), signal: new AbortController().signal })

    // Equal revisions keep the local cache to preserve unsaved local work.
    expect(project.load).toHaveBeenCalledWith(localData.project, expect.anything())
  })

  it('should treat a restored local cache as unsaved', async () => {
    const cloudData = makeCloudSerialized('alice', 'my-project', 1)
    const localData = makeLocalSerialized('alice', 'my-project', 1)
    const localCacheHelper = makeLocalCache(localData)
    const project = makeProject()
    const editing = makeEditing({ cloudData, project, localCacheHelper })

    await editing.loadProject({ reporter: makeReporter(), signal: new AbortController().signal })
    editing.startEditing()
    await flushPromises()

    expect(editing.dirty).toBe(true)
    expect(editing.saving?.state).toBe(SavingState.Pending)
  })
})
