import { ref, type WatchSource } from 'vue'
import { afterEach, beforeEach, describe, expect, vi, it } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { timeout } from '@/utils/utils'
import { Cancelled } from '@/utils/exception'
import { ProgressReporter } from '@/utils/progress'
import { ApiException, ApiExceptionCode } from '@/apis/common/exception'
import { ProjectType, Visibility, type ProjectData } from '@/apis/project'
import { type Files } from '@/models/common/file'
import type { PreferPublishedContent } from '@/models/common/cloud'
import { mockFile, MockProject } from '@/models/common/test'
import type { IProject, Metadata, ProjectSerialized } from '@/models/project'
import { GuidedCourseProject } from '@/models/guided-course/project'
import { PlaygroundCourseProject } from '@/models/playground-course/project'
import { makeSignedInMock, makeSignedInUser, makeSignedInUserQuery } from '@/stores/user/test'
import {
  Editing,
  SavingState,
  EditingMode,
  type CloudHelpers,
  type ILocalCache,
  type UIHelpersForLoadingProject
} from './editing'

function makeFiles() {
  return {
    'file1.txt': mockFile('file1.txt'),
    'file2.txt': mockFile('file2.txt'),
    'file3.txt': mockFile('file3.txt')
  }
}

function makeProject({
  files = makeFiles(),
  owner = 'owner',
  name = 'project'
}: {
  owner?: string
  name?: string
  files?: Files
} = {}) {
  return new MockProject(owner, name, files)
}

function makeCloudSerialized(owner: string, name: string, revision: number = 1): ProjectSerialized<Metadata> {
  return {
    metadata: {
      id: 'project-id',
      createdAt: '2025-01-01T00:00:00Z',
      updatedAt: '2025-01-01T00:00:00Z',
      owner,
      remixedFrom: null,
      name,
      type: ProjectType.Game,
      displayName: name,
      revision,
      visibility: Visibility.Private,
      description: '',
      instructions: '',
      extraSettings: {},
      thumbnail: null,
      viewCount: 0,
      likeCount: 0,
      releaseCount: 0,
      remixCount: 0,
      aiDescription: null,
      aiDescriptionHash: null
    },
    files: { 'main.spx': mockFile('main.spx') }
  }
}

function makeLocalSerialized(owner: string, name: string, revision?: number): ProjectSerialized {
  return {
    metadata: { owner, name, revision },
    files: { 'main.spx': mockFile('main.spx') }
  }
}

function makeSavedSerialized({ metadata, files }: ProjectSerialized) {
  return {
    metadata: {
      ...makeCloudSerialized('owner', 'project').metadata,
      ...metadata,
      latestRelease: null,
      owner: metadata.owner ?? 'owner',
      name: metadata.name ?? 'project',
      revision: metadata.revision ?? 1
    },
    files
  }
}

function makeCloudHelpers(): CloudHelpers {
  return {
    load: vi.fn().mockResolvedValue(makeCloudSerialized('owner', 'project')),
    save: vi.fn().mockImplementation(async (serialized) => makeSavedSerialized(serialized))
  }
}

function makeLocalCache(data: ProjectSerialized | null = null): ILocalCache {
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

function makeEditing({
  project = makeProject({}),
  isOnline = () => true,
  cloudHelpers = makeCloudHelpers(),
  localCacheHelper = makeLocalCache(),
  userQuery = makeSignedInUserQuery(makeSignedInUser(project.owner ?? null))
}: Partial<{
  project: IProject
  isOnline: WatchSource<boolean>
  cloudHelpers: CloudHelpers
  localCacheHelper: ILocalCache
  userQuery: ReturnType<typeof makeSignedInUserQuery>
}>) {
  return new Editing(project, cloudHelpers, localCacheHelper, isOnline, makeSignedInMock(userQuery))
}

// Extract the latest preferPublishedContent argument passed to cloudHelpers.load.
function getLatestPreferPublishedContent(
  load: CloudHelpers['load']
): Exclude<NonNullable<Parameters<CloudHelpers['load']>[2]>, boolean> {
  const preferPublishedContent = vi.mocked(load).mock.lastCall?.[2]
  if (typeof preferPublishedContent !== 'function') {
    throw new Error('preferPublishedContent function expected')
  }
  return preferPublishedContent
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

  it.each([GuidedCourseProject, PlaygroundCourseProject])('autosaves course model %s', async (Model) => {
    const project = new Model()
    project.setMetadata({ owner: 'teacher', name: 'lesson' })
    const localCacheHelper = makeLocalCache()
    const cloudHelpers = makeCloudHelpers()
    const editing = makeEditing({ project, localCacheHelper, cloudHelpers })
    editing.startEditing()
    if (project.type === ProjectType.GuidedCourse) project.setPrompt('Updated prompt')
    else project.setCourseCode('onStart => {}')
    await flushPromises()
    expect(editing.dirty).toBe(true)
    await vi.advanceTimersByTimeAsync(autoSaveToCloudDelay)
    const expected = expect.objectContaining({
      metadata: expect.objectContaining({ type: project.type }),
      files: project.exportFiles()
    })
    expect(localCacheHelper.save).toHaveBeenCalledWith(expected, expect.any(AbortSignal))
    expect(cloudHelpers.save).toHaveBeenCalledWith(expected, expect.any(AbortSignal))
    expect(project.metadata.id).toBe('project-id')
    expect(editing.dirty).toBe(false)
    editing.dispose()
    project.dispose()
  })

  it('should do auto-save correctly', async () => {
    const cloudHelpers = makeCloudHelpers()
    vi.mocked(cloudHelpers.save).mockImplementation(({ metadata, files }: ProjectSerialized, signal?: AbortSignal) =>
      timeout(500, signal).then(() => makeSavedSerialized({ metadata, files }))
    )
    const localCacheHelper = makeLocalCache()
    vi.mocked(localCacheHelper.save).mockImplementation((_serialized: ProjectSerialized, signal?: AbortSignal) =>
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
      .mockResolvedValue(makeSavedSerialized({ metadata: {}, files: {} }))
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
    vi.mocked(cloudHelpers.save).mockImplementation(({ metadata, files }: ProjectSerialized, signal?: AbortSignal) =>
      timeout(500, signal).then(() => makeSavedSerialized({ metadata, files }))
    )
    const editing = makeEditing({ project, cloudHelpers })
    editing.startEditing()

    project.setFile('file1.txt', mockFile('file1.txt updated'))
    await flushPromises()
    vi.advanceTimersByTime(autoSaveToCloudDelay)
    await flushPromises()

    const flushPromise = editing.saving!.flush()
    expect(cloudHelpers.save).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(500)
    await expect(flushPromise).resolves.toBeUndefined()
    expect(cloudHelpers.save).toHaveBeenCalledTimes(1)
  })

  it('should retry a failed save when flushing', async () => {
    const project = makeProject()
    const cloudHelpers = makeCloudHelpers()
    vi.mocked(cloudHelpers.save)
      .mockRejectedValueOnce(new Error('Cloud save failed'))
      .mockResolvedValue(makeSavedSerialized({ metadata: {}, files: {} }))
    const editing = makeEditing({ project, cloudHelpers })
    editing.startEditing()

    project.setFile('file1.txt', mockFile('file1.txt updated'))
    await flushPromises()
    vi.advanceTimersByTime(autoSaveToCloudDelay)
    await flushPromises()
    expect(editing.saving?.state).toBe(SavingState.Failed)

    await expect(editing.saving!.flush()).resolves.toBeUndefined()
    expect(cloudHelpers.save).toHaveBeenCalledTimes(2)
    expect(editing.saving?.state).toBe(SavingState.Completed)
    expect(editing.dirty).toBe(false)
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
    project.revision = 1
    const cloudHelpers = makeCloudHelpers()
    const localCacheHelper = makeLocalCache()
    let finish!: () => void
    const inFlight = new Promise<void>((resolve) => (finish = resolve))
    vi.mocked(cloudHelpers.save).mockImplementationOnce(async ({ metadata, files }) => {
      await inFlight
      return makeSavedSerialized({ metadata: { ...metadata, revision: 2 }, files })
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
    expect((await localCacheHelper.load())?.metadata.revision).toBe(1)
    expect(cloudHelpers.save).toHaveBeenCalledTimes(1)

    finish()
    await flushPromises()
    const draft = await localCacheHelper.load()
    expect(draft?.metadata.revision).toBe(2)
    expect(draft?.files['file1.txt']).toBe(latestFile)
    vi.mocked(cloudHelpers.load).mockResolvedValue(makeCloudSerialized('owner', 'project', 2))
    const reopened = makeEditing({ cloudHelpers, localCacheHelper })
    const confirmDiscardStaleCache = vi.fn().mockResolvedValue(false)
    await reopened.loadProject(
      'owner',
      'project',
      { confirmDiscardStaleCache, confirmOpenTargetWithAnotherInCache: vi.fn(), openProject: vi.fn() },
      new ProgressReporter(() => {}),
      new AbortController().signal
    )
    expect(confirmDiscardStaleCache).not.toHaveBeenCalled()
    expect(reopened.dirty).toBe(true)
    await editing.flushSaving()
    expect(vi.mocked(cloudHelpers.save).mock.calls.map(([snapshot]) => snapshot.metadata.revision)).toEqual([1, 2])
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
    expect((await localCacheHelper.load())?.files['file1.txt']).toBe(latestFile)
  })

  it('should not trigger auto-save for effect-free mode', async () => {
    const project = makeProject({ owner: 'project-owner' })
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
    const project = makeProject({ owner: 'project-owner' })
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

    userQuery.data.value = makeSignedInUser('project-owner')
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
    const project = makeProject({ owner: 'project-owner' })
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

    userQuery.data.value = makeSignedInUser('project-owner')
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
    vi.mocked(cloudHelpers.save).mockImplementation(({ metadata, files }: ProjectSerialized, signal?: AbortSignal) =>
      timeout(500, signal).then(() => makeSavedSerialized({ metadata, files }))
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

  function makeUIHelpers(overrides?: Partial<UIHelpersForLoadingProject>): UIHelpersForLoadingProject {
    return {
      confirmOpenTargetWithAnotherInCache: vi.fn().mockResolvedValue(true),
      confirmDiscardStaleCache: vi.fn().mockResolvedValue(true),
      openProject: vi.fn(),
      ...overrides
    }
  }

  it('should load project from cloud when no local cache exists', async () => {
    const cloudData = makeCloudSerialized('alice', 'my-project', 1)
    const cloudHelpers = makeCloudHelpers()
    vi.mocked(cloudHelpers.load).mockResolvedValue(cloudData)
    const localCacheHelper = makeLocalCache()

    const project = makeProject({ owner: 'alice', name: 'my-project' })
    const editing = makeEditing({ project, cloudHelpers, localCacheHelper })

    const ac = new AbortController()
    await editing.loadProject('alice', 'my-project', makeUIHelpers(), makeReporter(), ac.signal)

    expect(cloudHelpers.load).toHaveBeenCalledWith('alice', 'my-project', expect.any(Function), ac.signal)
    expect(project.load).toHaveBeenCalledWith(cloudData, ac.signal)
  })

  it('should load project from cloud and clear local cache when local cache loading fails', async () => {
    const cloudData = makeCloudSerialized('alice', 'my-project', 1)
    const cloudHelpers = makeCloudHelpers()
    vi.mocked(cloudHelpers.load).mockResolvedValue(cloudData)
    const localCacheHelper = makeLocalCache()
    vi.mocked(localCacheHelper.load).mockRejectedValue(new Error('Local cache load failed'))

    const project = makeProject({ owner: 'alice', name: 'my-project' })
    const editing = makeEditing({ project, cloudHelpers, localCacheHelper })

    const ac = new AbortController()
    await editing.loadProject('alice', 'my-project', makeUIHelpers(), makeReporter(), ac.signal)

    expect(cloudHelpers.load).toHaveBeenCalledWith('alice', 'my-project', expect.any(Function), ac.signal)
    expect(project.load).toHaveBeenCalledWith(cloudData, ac.signal)
    expect(localCacheHelper.clear).toHaveBeenCalled()
  })

  it.each([
    { revision: 1, discard: true },
    { revision: 1, discard: false },
    { revision: 4, discard: false }
  ])('should honor the choice to discard a stale draft ($revision, $discard)', async ({ revision, discard }) => {
    const cloudData = makeCloudSerialized('alice', 'my-project', 3)
    const localData = makeLocalSerialized('alice', 'my-project', revision)
    const cloudHelpers = makeCloudHelpers()
    vi.mocked(cloudHelpers.load).mockResolvedValue(cloudData)
    const localCacheHelper = makeLocalCache(localData)

    const project = makeProject({ owner: 'alice', name: 'my-project' })
    const editing = makeEditing({ project, cloudHelpers, localCacheHelper })

    const helpers = makeUIHelpers({ confirmDiscardStaleCache: vi.fn().mockResolvedValue(discard) })
    await editing.loadProject('alice', 'my-project', helpers, makeReporter(), new AbortController().signal)

    expect(project.load).toHaveBeenCalledWith(discard ? cloudData : localData, expect.anything())
    expect(helpers.confirmDiscardStaleCache).toHaveBeenCalledOnce()
    expect(localCacheHelper.clear).toHaveBeenCalledTimes(discard ? 1 : 0)
    expect(editing.conflict != null).toBe(!discard)
    if (!discard) {
      const write = vi.fn()
      await expect(editing.writeToCloud(write)).rejects.toBe(editing.conflict)
      expect(write).not.toHaveBeenCalled()
    }
  })

  it('should clear cache and load from cloud when cache owner mismatches', async () => {
    const cloudData = makeCloudSerialized('alice', 'my-project', 1)
    const localData = makeLocalSerialized('bob', 'my-project', 2)
    const cloudHelpers = makeCloudHelpers()
    vi.mocked(cloudHelpers.load).mockResolvedValue(cloudData)
    const localCacheHelper = makeLocalCache(localData)

    const project = makeProject({ owner: 'alice', name: 'my-project' })
    const editing = makeEditing({ project, cloudHelpers, localCacheHelper })

    await editing.loadProject('alice', 'my-project', makeUIHelpers(), makeReporter(), new AbortController().signal)

    expect(localCacheHelper.clear).toHaveBeenCalled()
    expect(project.load).toHaveBeenCalledWith(cloudData, expect.anything())
  })

  it('should clear cache and load from cloud when cache name mismatches', async () => {
    const cloudData = makeCloudSerialized('alice', 'my-project', 1)
    const localData = makeLocalSerialized('alice', 'other-project', 2)
    const cloudHelpers = makeCloudHelpers()
    vi.mocked(cloudHelpers.load).mockResolvedValue(cloudData)
    const localCacheHelper = makeLocalCache(localData)

    const project = makeProject({ owner: 'alice', name: 'my-project' })
    const editing = makeEditing({ project, cloudHelpers, localCacheHelper })

    const helpers = makeUIHelpers()
    vi.mocked(helpers.confirmOpenTargetWithAnotherInCache).mockResolvedValue(true)

    await editing.loadProject('alice', 'my-project', helpers, makeReporter(), new AbortController().signal)

    expect(helpers.confirmOpenTargetWithAnotherInCache).toHaveBeenCalledWith('my-project', 'other-project')
    expect(localCacheHelper.clear).toHaveBeenCalled()
    expect(project.load).toHaveBeenCalledWith(cloudData, expect.anything())
  })

  it('should treat project name input with different casing as the same project after cloud resolution', async () => {
    const cloudData = makeCloudSerialized('alice', 'my-project', 1)
    const localData = makeLocalSerialized('alice', 'my-project', 1)
    const cloudHelpers = makeCloudHelpers()
    vi.mocked(cloudHelpers.load).mockResolvedValue(cloudData)
    const localCacheHelper = makeLocalCache(localData)

    const project = makeProject({ owner: 'alice', name: 'my-project' })
    const editing = makeEditing({ project, cloudHelpers, localCacheHelper })

    const helpers = makeUIHelpers()

    await editing.loadProject('alice', 'My-Project', helpers, makeReporter(), new AbortController().signal)

    expect(helpers.confirmOpenTargetWithAnotherInCache).not.toHaveBeenCalled()
    expect(localCacheHelper.clear).not.toHaveBeenCalled()
    expect(project.load).toHaveBeenCalledWith(localData, expect.anything())
  })

  it('should open cached project and throw Cancelled when user chooses cached project over target', async () => {
    const cloudData = makeCloudSerialized('alice', 'my-project', 1)
    const localData = makeLocalSerialized('alice', 'cached-project', 2)
    const cloudHelpers = makeCloudHelpers()
    vi.mocked(cloudHelpers.load).mockResolvedValue(cloudData)
    const localCacheHelper = makeLocalCache(localData)

    const project = makeProject({ owner: 'alice', name: 'my-project' })
    const editing = makeEditing({ project, cloudHelpers, localCacheHelper })

    const helpers = makeUIHelpers()
    vi.mocked(helpers.confirmOpenTargetWithAnotherInCache).mockResolvedValue(false)

    await expect(
      editing.loadProject('alice', 'my-project', helpers, makeReporter(), new AbortController().signal)
    ).rejects.toThrow(Cancelled)
    expect(localCacheHelper.clear).not.toHaveBeenCalled()
    expect(helpers.openProject).toHaveBeenCalledWith('alice', 'cached-project')
    expect(project.load).not.toHaveBeenCalled()
  })

  it('should load project when the model starts without owner or name', async () => {
    const cloudData = makeCloudSerialized('alice', 'my-project', 1)
    const cloudHelpers = makeCloudHelpers()
    vi.mocked(cloudHelpers.load).mockResolvedValue(cloudData)
    const project = new MockProject(undefined, undefined, makeFiles())
    const editing = makeEditing({
      project,
      cloudHelpers,
      userQuery: makeSignedInUserQuery(makeSignedInUser('alice'))
    })

    await editing.loadProject('alice', 'my-project', makeUIHelpers(), makeReporter(), new AbortController().signal)

    expect(project.load).toHaveBeenCalledWith(cloudData, expect.anything())
    expect(editing.mode).toBe(EditingMode.AutoSave)
  })

  it('should set preferPublishedContent to false when signed-in user is the owner', async () => {
    const cloudData = makeCloudSerialized('alice', 'my-project', 1)
    const cloudHelpers = makeCloudHelpers()
    vi.mocked(cloudHelpers.load).mockResolvedValue(cloudData)
    const localCacheHelper = makeLocalCache()

    const project = makeProject({ owner: 'alice', name: 'my-project' })
    const editing = new Editing(
      project,
      cloudHelpers,
      localCacheHelper,
      () => true,
      makeSignedInMock(makeSignedInUserQuery(makeSignedInUser('alice')))
    )

    const ac = new AbortController()
    await editing.loadProject('alice', 'my-project', makeUIHelpers(), makeReporter(), ac.signal)

    expect(cloudHelpers.load).toHaveBeenCalledWith('alice', 'my-project', expect.any(Function), ac.signal)
    const preferPublishedContent = getLatestPreferPublishedContent(cloudHelpers.load)
    await expect(preferPublishedContent({ owner: 'alice' } as ProjectData)).resolves.toBe(false)
  })

  it('should set preferPublishedContent to true when signed-in user is not the owner', async () => {
    const cloudData = makeCloudSerialized('alice', 'my-project', 1)
    const cloudHelpers = makeCloudHelpers()
    vi.mocked(cloudHelpers.load).mockResolvedValue(cloudData)
    const localCacheHelper = makeLocalCache()

    const project = makeProject({ owner: 'alice', name: 'my-project' })
    const editing = new Editing(
      project,
      cloudHelpers,
      localCacheHelper,
      () => true,
      makeSignedInMock(makeSignedInUserQuery(makeSignedInUser('bob')))
    )

    const ac = new AbortController()
    await editing.loadProject('alice', 'my-project', makeUIHelpers(), makeReporter(), ac.signal)

    expect(cloudHelpers.load).toHaveBeenCalledWith('alice', 'my-project', expect.any(Function), ac.signal)
    const preferPublishedContent = getLatestPreferPublishedContent(cloudHelpers.load)
    await expect(preferPublishedContent({ owner: 'alice' } as ProjectData)).resolves.toBe(true)
  })

  it('loads the owner project using local identity before user information resolves', async () => {
    const cloudData = makeCloudSerialized('alice', 'my-project', 1)
    const cloudHelpers = makeCloudHelpers()
    vi.mocked(cloudHelpers.load).mockImplementation(async (_owner, _name, preferPublishedContent) => {
      expect(preferPublishedContent).toBeTypeOf('function')
      await (preferPublishedContent as Exclude<PreferPublishedContent, boolean>)({ owner: 'alice' } as ProjectData)
      return cloudData
    })
    const localCacheHelper = makeLocalCache()
    const userQuery = makeSignedInUserQuery(null, true)
    const project = makeProject({ owner: 'alice', name: 'my-project' })
    const editing = new Editing(
      project,
      cloudHelpers,
      localCacheHelper,
      () => true,
      makeSignedInMock(userQuery, ref('alice'))
    )

    const ac = new AbortController()
    const loadPromise = editing.loadProject('alice', 'my-project', makeUIHelpers(), makeReporter(), ac.signal)
    await flushPromises()

    expect(cloudHelpers.load).toHaveBeenCalledWith('alice', 'my-project', expect.any(Function), ac.signal)
    await loadPromise
    expect(userQuery.data.value).toBeNull()
    expect(project.load).toHaveBeenCalled()

    const preferPublishedContent = getLatestPreferPublishedContent(cloudHelpers.load)
    await expect(preferPublishedContent({ owner: 'alice' } as ProjectData)).resolves.toBe(false)
  })

  it('should treat owner input with different casing as the same owner', async () => {
    const cloudData = makeCloudSerialized('alice', 'my-project', 1)
    const localData = makeLocalSerialized('alice', 'my-project', 1)
    const cloudHelpers = makeCloudHelpers()
    vi.mocked(cloudHelpers.load).mockResolvedValue(cloudData)
    const localCacheHelper = makeLocalCache(localData)

    const project = new MockProject(undefined, undefined, makeFiles())
    const editing = makeEditing({
      project,
      cloudHelpers,
      localCacheHelper,
      userQuery: makeSignedInUserQuery(makeSignedInUser('alice'))
    })

    const ac = new AbortController()
    await editing.loadProject('Alice', 'my-project', makeUIHelpers(), makeReporter(), ac.signal)

    expect(cloudHelpers.load).toHaveBeenCalledWith('Alice', 'my-project', expect.any(Function), ac.signal)
    const preferPublishedContent = getLatestPreferPublishedContent(cloudHelpers.load)
    await expect(preferPublishedContent({ owner: 'alice' } as ProjectData)).resolves.toBe(false)
    expect(localCacheHelper.clear).not.toHaveBeenCalled()
    expect(project.load).toHaveBeenCalledWith(localData, expect.anything())
    expect(editing.mode).toBe(EditingMode.AutoSave)
  })

  it('should prefer local cache when cloud and local revisions are equal', async () => {
    const cloudData = makeCloudSerialized('alice', 'my-project', 1)
    const localData = makeLocalSerialized('alice', 'my-project', 1)
    const cloudHelpers = makeCloudHelpers()
    vi.mocked(cloudHelpers.load).mockResolvedValue(cloudData)
    const localCacheHelper = makeLocalCache(localData)

    const project = makeProject({ owner: 'alice', name: 'my-project' })
    const editing = makeEditing({ project, cloudHelpers, localCacheHelper })

    await editing.loadProject('alice', 'my-project', makeUIHelpers(), makeReporter(), new AbortController().signal)

    // Equal revisions keep the local cache to preserve unsaved local work.
    expect(project.load).toHaveBeenCalledWith(localData, expect.anything())
  })

  it('should treat a restored local cache as unsaved', async () => {
    const cloudData = makeCloudSerialized('alice', 'my-project', 1)
    const localData = makeLocalSerialized('alice', 'my-project', 1)
    const cloudHelpers = makeCloudHelpers()
    vi.mocked(cloudHelpers.load).mockResolvedValue(cloudData)
    const localCacheHelper = makeLocalCache(localData)
    const project = makeProject({ owner: 'alice', name: 'my-project' })
    const editing = makeEditing({ project, cloudHelpers, localCacheHelper })

    await editing.loadProject('alice', 'my-project', makeUIHelpers(), makeReporter(), new AbortController().signal)
    editing.startEditing()
    await flushPromises()

    expect(editing.dirty).toBe(true)
    expect(editing.saving?.state).toBe(SavingState.Pending)
  })

  it('flushes synchronous edits made before watchers run', async () => {
    const cloudHelpers = makeCloudHelpers()
    const localCacheHelper = makeLocalCache()
    const project = makeProject()
    const editing = makeEditing({ project, localCacheHelper, cloudHelpers })
    editing.startEditing()

    const updatedFile = mockFile('file1.txt updated')
    project.setFile('file1.txt', updatedFile)
    await editing.flushSaving()

    expect(cloudHelpers.save).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        files: expect.objectContaining({ 'file1.txt': updatedFile })
      }),
      expect.any(AbortSignal)
    )
    expect(editing.dirty).toBe(false)
    editing.dispose()
  })

  it('exports the composed project snapshot via exportProject', async () => {
    const project = makeProject()
    const editing = makeEditing({ project })
    const ac = new AbortController()

    const exported = await editing.exportProject(ac.signal)

    expect(project.export).toHaveBeenCalledWith(ac.signal)
    expect(exported.files).toEqual(project.exportFiles())
    editing.dispose()
  })
})
