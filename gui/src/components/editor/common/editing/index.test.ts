import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, vi, it } from 'vitest'
import { ref } from 'vue'
import { Cancelled } from '@/utils/exception'
import { ProgressReporter } from '@/utils/progress'
import { timeout } from '@/utils/utils'
import { ApiException, ApiExceptionCode } from '@/apis/common/exception'
import { ProjectType, Visibility } from '@/apis/project'
import { FS } from '@/models/common/fs'
import { extractAIDescription } from '@/models/common'
import * as cloud from '@/models/common/cloud/file'
import { type LocalBackupData } from '@/models/common/cloud/local-backup'
import { mockProjectRecordData } from '@/models/common/cloud/test'
import { mockFile, MockProject } from '@/models/common/test'
import { GameProject } from '@/models/game/project'
import { GuidedLessonProject } from '@/models/guided-lesson/project'
import { PlaygroundLessonProject } from '@/models/playground-lesson/project'
import { makeSignedInUser, makeSignedInUserQuery } from '@/stores/user/test'
import {
  deferred,
  makeProject,
  makeCloudData,
  makeLocalBackupData,
  mockCloudWrites,
  makeBackupStore,
  makeUIHelpers,
  makeEditing,
  autoSaveToCloudDelay
} from '../test'
import type { AutoUpdateContext } from './auto-updater'
import { EditingMode, SavingState } from './index'

let saveCloud: ReturnType<typeof mockCloudWrites>
beforeEach(() => {
  vi.useFakeTimers()
  saveCloud = mockCloudWrites()
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('CloudEditing', () => {
  const retryAutoSaveToCloudDelay = 5000 + 1 // 5s + 1ms

  it('preloads changed files without restarting on metadata-only edits', async () => {
    const file = mockFile('main.spx')
    const read = vi.spyOn(file, 'arrayBuffer')
    const project = new MockProject({ 'main.spx': file })
    const { editing } = makeEditing({ project, cloudData: null })
    editing.init()
    expect(read).toHaveBeenCalledOnce()
    const signal = read.mock.calls[0][0]!
    project.setDisplayName('New name')
    await flushPromises()
    expect(read).toHaveBeenCalledOnce()
    expect(signal.aborted).toBe(false)
    const replacement = mockFile('main.spx')
    const readReplacement = vi.spyOn(replacement, 'arrayBuffer')
    project.setFile('main.spx', replacement)
    await flushPromises()
    expect(signal.aborted).toBe(true)
    expect(readReplacement).toHaveBeenCalledOnce()
  })

  it('initializes each updater once and starts a round for each edit, including no-ops, merged input, undo and redo', async () => {
    const project = makeProject()
    const { editing } = makeEditing({ project, cloudData: null })
    const rounds: AutoUpdateContext[] = []
    const unregister = editing.registerUpdater({
      update: (ctx) => {
        rounds.push(ctx)
      },
      flush: async () => {}
    })
    expect(rounds).toHaveLength(0)
    editing.init()
    const late = { update: vi.fn<(ctx: AutoUpdateContext) => void>(), flush: async () => {} }
    editing.registerUpdater(late)
    expect(late.update.mock.calls[0][0].isInit).toBe(true)
    const action = { name: { en: 'Type', zh: '输入' }, mergeable: true }
    await editing.history.doAction(action, () => {})
    expect(rounds).toHaveLength(2)
    for (const displayName of ['A', 'AB']) {
      await editing.history.doAction(action, () => project.setDisplayName(displayName))
    }
    await editing.history.undo()
    expect(editing.history.getUndoAction()).toBeNull()
    await editing.history.redo()
    expect(project.displayName).toBe('AB')
    expect(rounds.map((r) => r.isInit)).toEqual([true, false, false, false, false, false])
    expect(rounds.map((r) => r.signal.aborted)).toEqual([true, true, true, true, true, false])
    unregister()
    expect(rounds[5].signal.aborted).toBe(true)
    await editing.history.undo()
    expect(rounds).toHaveLength(6)
    expect(late.update.mock.lastCall![0].signal.aborted).toBe(false)
    editing.dispose()
    expect(late.update.mock.lastCall![0].signal.aborted).toBe(true)
  })

  it('follows a superseding edit during flush and ignores writes by other updaters', async () => {
    const project = makeProject()
    const { editing } = makeEditing({ project, cloudData: null })
    editing.init()
    const update = vi.fn()
    const flush = vi
      .fn<() => Promise<void>>()
      .mockImplementationOnce(() => new Promise(() => {}))
      .mockResolvedValue(undefined)
    editing.registerUpdater({ update, flush })
    editing.registerUpdater({
      update: vi.fn(),
      flush: () => editing.mutex.runExclusive(() => project.setDescription('Automatic'))
    })
    const waiting = editing.flushEdits()
    await flushPromises()
    expect(flush).toHaveBeenCalledOnce()
    expect(update).toHaveBeenCalledOnce()
    expect(editing.history.getUndoAction()).toBeNull()
    expect(editing.dirty).toBe(true)
    await editing.history.doAction({ name: { en: 'Edit', zh: '编辑' } }, () => project.setDisplayName('B'))
    await waiting
    expect(update).toHaveBeenCalledTimes(2)
    expect(flush).toHaveBeenCalledTimes(2)
  })

  it.each([GuidedLessonProject, PlaygroundLessonProject])('autosaves lesson model %s', async (Model) => {
    const project = new Model(new FS())
    const backupStore = makeBackupStore()
    const { editing, cloudRecord } = makeEditing({ project, backupStore })
    editing.init()
    if (project.type === ProjectType.GuidedLesson) project.setPrompt('Updated prompt')
    else project.setLessonCode('onStart => {}')
    await flushPromises()
    expect(editing.dirty).toBe(true)
    await vi.advanceTimersByTimeAsync(autoSaveToCloudDelay)
    const expected = expect.objectContaining({
      metadata: expect.objectContaining({ type: project.type }),
      files: project.export().files
    })
    expect(backupStore.save).toHaveBeenCalledWith(
      expect.objectContaining({ project: expected }),
      expect.any(AbortSignal)
    )
    expect(cloud.saveFiles).toHaveBeenCalledWith(project.export().files, expect.any(AbortSignal))
    expect(saveCloud).toHaveBeenCalledOnce()
    expect(cloudRecord?.data.id).toBe('project-id')
    expect(editing.dirty).toBe(false)
    editing.dispose()
    project.dispose()
  })

  it('observes metadata-only edits immediately and never repeats a flushed save', async () => {
    const project = new GameProject(new FS())
    const { editing, cloudRecord } = makeEditing({ project })
    editing.init()
    const files = project.export().files
    project.setDisplayName('Metadata only')
    expect(editing.dirty).toBe(true)
    await editing.flushSaving()
    expect(editing.dirty).toBe(false)
    expect(project.export().files).toBe(files)
    expect(saveCloud.mock.lastCall?.[2].displayName).toBe('Metadata only')
    saveCloud.mockResolvedValueOnce(
      mockProjectRecordData({ revision: 3, name: 'new-name', visibility: Visibility.Public, releaseCount: 1 })
    )
    await cloudRecord!.rename('new-name')
    await vi.advanceTimersByTimeAsync(10000)
    expect(saveCloud).toHaveBeenCalledTimes(2)
    expect(saveCloud.mock.lastCall?.[2]).toMatchObject({ name: 'new-name', expectedRevision: 2 })
    expect(editing.dirty).toBe(false)
    project.setDescription('Changed again')
    await vi.advanceTimersByTimeAsync(1600)
    expect(saveCloud).toHaveBeenCalledTimes(3)
    expect(saveCloud.mock.lastCall?.[2]).not.toHaveProperty('revision')
    expect(saveCloud).toHaveBeenLastCalledWith(
      'owner',
      'new-name',
      expect.objectContaining({
        description: 'Changed again',
        expectedRevision: 3,
        visibility: Visibility.Public
      })
    )
    editing.dispose()
    project.dispose()
  })

  it('keeps B dirty until a second write commits against the revision returned for A', async () => {
    const project = new GameProject(new FS())
    const { editing, cloudRecord } = makeEditing({
      project,
      cloudData: makeCloudData('owner', 'name', 5)
    })
    editing.init()
    const { promise: pendingA, resolve: finishA } = deferred()
    const { promise: pendingB, resolve: finishB } = deferred()
    saveCloud
      .mockImplementationOnce(async () => {
        await pendingA
        return mockProjectRecordData({ revision: 6 })
      })
      .mockImplementationOnce(async () => {
        await pendingB
        return mockProjectRecordData({ revision: 7 })
      })
    project.setDisplayName('A')
    await vi.advanceTimersByTimeAsync(1600)
    expect(saveCloud).toHaveBeenCalledOnce()
    const cover = mockFile('new.png')
    project.setDisplayName('B')
    project.setThumbnail(cover)
    project.setAIDescription('summary', 'hash')
    const flushed = vi.fn()
    const wait = editing.flushSaving().then(flushed)
    finishA()
    await flushPromises()
    expect(project.displayName).toBe('B')
    expect(cloudRecord?.data.revision).toBe(6)
    expect(project.thumbnail).toBe(cover)
    expect(editing.dirty).toBe(true)
    expect(flushed).not.toHaveBeenCalled()
    expect(saveCloud.mock.calls.map(([, , params]) => params)).toMatchObject([
      { displayName: 'A', expectedRevision: 5 },
      { displayName: 'B', expectedRevision: 6 }
    ])
    expect(vi.mocked(cloud.saveFile).mock.lastCall?.[0]).toBe(cover)
    expect(saveCloud.mock.lastCall?.[2].thumbnail).toBe('https://example.com/cover.png')
    expect(await extractAIDescription({ ...vi.mocked(cloud.saveFiles).mock.lastCall![0] })).toMatchObject({
      aiDescription: 'summary',
      aiDescriptionHash: 'hash'
    })
    finishB()
    await wait
    expect(cloudRecord?.data.revision).toBe(7)
    expect(editing.dirty).toBe(false)
    await vi.advanceTimersByTimeAsync(10000)
    expect(saveCloud).toHaveBeenCalledTimes(2)
    editing.dispose()
    project.dispose()
  })

  it('does not schedule a backup or upload for an intermediate transaction state', async () => {
    const project = new GuidedLessonProject(new FS())
    const backupStore = makeBackupStore()
    const { editing } = makeEditing({ project, backupStore })
    const { history } = editing
    editing.init()
    const { promise: pending, resolve: finish } = deferred()
    const action = history.doAction({ name: { en: 'Edit', zh: '编辑' } }, async () => {
      project.setPrompt('Intermediate')
      await pending
      project.setPrompt('Complete')
    })
    await vi.advanceTimersByTimeAsync(3000)
    expect(backupStore.save).not.toHaveBeenCalled()
    expect(saveCloud).not.toHaveBeenCalled()
    finish()
    await action
    await vi.advanceTimersByTimeAsync(1600)
    expect(backupStore.save).toHaveBeenCalledOnce()
    expect(backupStore.save.mock.calls[0][0].project).toBe(project.export())
    expect(saveCloud).toHaveBeenCalledOnce()
    editing.dispose()
    project.dispose()
  })

  it('waits for the whole action while another tab with the same identity can save independently', async () => {
    const first = new GuidedLessonProject(new FS())
    const second = new GuidedLessonProject(new FS())
    const { editing: a } = makeEditing({ project: first })
    const { editing: b } = makeEditing({ project: second })
    a.init()
    b.init()
    const { promise: pending, resolve: finish } = deferred()
    const edit = a.history.doAction({ name: { en: 'Edit', zh: '编辑' } }, async () => {
      first.setPrompt('In progress')
      await pending
      first.setDisplayName('Final')
    })
    const flush = a.flushSaving()
    second.setDisplayName('Other tab')
    await b.flushSaving()
    expect(saveCloud).toHaveBeenCalledOnce()
    expect(saveCloud.mock.lastCall?.[2].displayName).toBe('Other tab')
    expect(b.mutex).not.toBe(a.mutex)
    expect(b.history).not.toBe(a.history)
    finish()
    await Promise.all([edit, flush])
    expect(a.history.getUndoAction()).not.toBeNull()
    expect(b.history.getUndoAction()).toBeNull()
    expect(saveCloud).toHaveBeenCalledTimes(2)
    expect(saveCloud.mock.lastCall?.[2].displayName).toBe('Final')
    a.dispose()
    b.dispose()
    first.dispose()
    second.dispose()
  })

  it('rejects a flush that cannot save instead of allowing publication to continue', async () => {
    const { editing, project } = makeEditing({
      project: makeProject(),
      userQuery: makeSignedInUserQuery(makeSignedInUser('viewer'))
    })
    await expect(editing.flushSaving()).rejects.toBeInstanceOf(Cancelled)
    editing.init()
    project.setDisplayName('effect-free')
    await expect(editing.flushSaving()).rejects.toBeInstanceOf(Cancelled)
    expect(editing.dirty).toBe(true)
    expect(editing.saving).toBeNull()
    editing.dispose()
    await expect(editing.flushSaving()).rejects.toBeInstanceOf(Cancelled)
  })

  it('should do auto-save correctly', async () => {
    saveCloud.mockImplementation((owner, name, params) =>
      timeout(500).then(() => mockProjectRecordData({ owner, name, revision: params.expectedRevision + 1 }))
    )
    const backupStore = makeBackupStore()
    vi.mocked(backupStore.save).mockImplementation((_serialized: LocalBackupData, signal?: AbortSignal) =>
      timeout(100, signal)
    )
    const project = makeProject()
    const { editing } = makeEditing({ project, backupStore })
    editing.init()

    expect(editing.mode).toBe(EditingMode.AutoSave)
    expect(editing.dirty).toBe(false)
    expect(editing.saving).toBeNull()

    project.setFile('file1.txt', mockFile('file1.txt updated'))
    await flushPromises()
    expect(editing.dirty).toBe(true)
    expect(editing.saving?.state).toBe(SavingState.Pending)
    expect(editing.saving?.error).toBeNull()

    await vi.advanceTimersByTimeAsync(autoSaveToCloudDelay)
    expect(backupStore.save).toHaveBeenCalledTimes(1)

    expect(saveCloud).toHaveBeenCalledTimes(1)
    expect(editing.saving?.state).toBe(SavingState.InProgress)

    await vi.advanceTimersByTimeAsync(500)
    expect(editing.dirty).toBe(false)
    expect(editing.saving?.state).toBe(SavingState.Completed)
    expect(backupStore.clear).toHaveBeenCalledTimes(1)
  })

  // https://github.com/goplus/builder/pull/794#discussion_r1728120369
  it('should handle failed auto-save-to-cloud correctly', async () => {
    const project = makeProject()
    saveCloud
      .mockRejectedValueOnce(new Error('Cloud save failed'))
      .mockRejectedValueOnce(new Error('Cloud save failed again'))
      .mockResolvedValue(mockProjectRecordData())
    const { editing, backupStore } = makeEditing({ project })
    editing.init()

    project.setFile('file1.txt', mockFile('file1.txt updated'))
    await flushPromises()

    await vi.advanceTimersByTimeAsync(autoSaveToCloudDelay)
    expect(saveCloud).toHaveBeenCalledTimes(1)
    expect(editing.saving?.state).toBe(SavingState.Failed)
    expect(editing.saving?.error).toBeInstanceOf(Error)

    await vi.advanceTimersByTimeAsync(retryAutoSaveToCloudDelay)
    expect(saveCloud).toHaveBeenCalledTimes(2)
    expect(editing.saving?.state).toBe(SavingState.Failed)

    await vi.advanceTimersByTimeAsync(retryAutoSaveToCloudDelay)
    expect(saveCloud).toHaveBeenCalledTimes(3)
    expect(backupStore.save).toHaveBeenCalledOnce()
    expect(editing.dirty).toBe(false)
    expect(editing.saving?.state).toBe(SavingState.Completed)
  })

  it('should reuse an in-progress save when flushing', async () => {
    const project = makeProject()
    saveCloud.mockImplementation((owner, name, params) =>
      timeout(500).then(() => mockProjectRecordData({ owner, name, revision: params.expectedRevision + 1 }))
    )
    const { editing } = makeEditing({ project })
    editing.init()

    project.setFile('file1.txt', mockFile('file1.txt updated'))
    await flushPromises()
    await vi.advanceTimersByTimeAsync(autoSaveToCloudDelay)

    const flushPromise = editing.flushSaving()
    expect(saveCloud).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(500)
    await expect(flushPromise).resolves.toBeUndefined()
    expect(saveCloud).toHaveBeenCalledTimes(1)
  })

  it('should retry a failed save when flushing', async () => {
    const project = makeProject()
    saveCloud.mockRejectedValueOnce(new Error('Cloud save failed')).mockResolvedValue(mockProjectRecordData())
    const { editing, backupStore } = makeEditing({ project })
    backupStore.save.mockRejectedValueOnce(new Error('Backup failed'))
    editing.init()

    project.setFile('file1.txt', mockFile('file1.txt updated'))
    await flushPromises()
    await vi.advanceTimersByTimeAsync(autoSaveToCloudDelay)
    expect(editing.saving?.state).toBe(SavingState.Failed)

    await expect(editing.flushSaving()).resolves.toBeUndefined()
    expect(backupStore.save).toHaveBeenCalledTimes(2)
    expect(saveCloud).toHaveBeenCalledTimes(2)
    expect(editing.saving?.state).toBe(SavingState.Completed)
    expect(editing.dirty).toBe(false)
    await vi.advanceTimersByTimeAsync(retryAutoSaveToCloudDelay)
    expect(saveCloud).toHaveBeenCalledTimes(2)
  })

  it('should stop retrying after it is disposed following a failed save', async () => {
    const project = makeProject()
    saveCloud.mockRejectedValue(new Error('Cloud save failed'))
    const { editing } = makeEditing({ project })
    editing.init()

    project.setFile('file1.txt', mockFile('file1.txt updated'))
    await flushPromises()
    await vi.advanceTimersByTimeAsync(autoSaveToCloudDelay)
    expect(editing.saving?.state).toBe(SavingState.Failed)

    editing.dispose()
    await vi.advanceTimersByTimeAsync(retryAutoSaveToCloudDelay)
    expect(saveCloud).toHaveBeenCalledTimes(1)
  })

  it('keeps the session dirty but records a dispatched write that commits after disposal', async () => {
    const project = makeProject()
    const { promise: pending, resolve: finish } = deferred()
    saveCloud.mockImplementationOnce(async () => {
      await pending
      return mockProjectRecordData({ revision: 2 })
    })
    const { editing, cloudRecord } = makeEditing({ project })
    editing.init()
    project.setDisplayName('Changed')
    const flush = editing.flushSaving()
    await flushPromises()
    expect(saveCloud).toHaveBeenCalledOnce()
    editing.dispose()
    finish()
    await expect(flush).rejects.toBeInstanceOf(Cancelled)
    expect(cloudRecord?.data.revision).toBe(2)
    expect(editing.dirty).toBe(true)
  })

  it('should cancel pending saving when editing is disposed', async () => {
    const project = makeProject()
    const { editing, backupStore } = makeEditing({ project })
    editing.init()

    project.setFile('file1.txt', mockFile('file1.txt updated'))
    await flushPromises()

    editing.dispose()
    await vi.advanceTimersByTimeAsync(autoSaveToCloudDelay)
    expect(backupStore.save).toHaveBeenCalledTimes(0)
    expect(saveCloud).toHaveBeenCalledTimes(0)
  })

  it('should only save the latest edit when a save is still pending', async () => {
    const project = makeProject()
    const { editing, backupStore } = makeEditing({ project })
    editing.init()

    project.setFile('file1.txt', mockFile('file1.txt updated'))
    await flushPromises()
    vi.advanceTimersByTime(100)
    project.setFile('file2.txt', mockFile('file2.txt updated'))
    await flushPromises()
    vi.advanceTimersByTime(100)
    project.setFile('file3.txt', mockFile('file3.txt updated'))
    await flushPromises()

    await vi.advanceTimersByTimeAsync(autoSaveToCloudDelay)
    expect(editing.dirty).toBe(false)
    expect(editing.saving?.state).toBe(SavingState.Completed)
    expect(backupStore.save).toHaveBeenCalledTimes(1)
    expect(saveCloud).toHaveBeenCalledTimes(1)
  })

  it.each([false, true])('uses the superseded save’s revision (B backed up: %s)', async (bBackedUp) => {
    const project = makeProject()
    const backupStore = makeBackupStore()
    const { promise: inFlight, resolve: finish } = deferred()
    saveCloud.mockImplementationOnce(async () => {
      await inFlight
      return mockProjectRecordData({ revision: 2 })
    })
    const { promise: pendingB, resolve: finishB } = deferred()
    saveCloud.mockImplementationOnce(async () => {
      await pendingB
      return mockProjectRecordData({ revision: 3 })
    })
    const { editing } = makeEditing({ project, backupStore })
    editing.init()
    project.setFile('file1.txt', mockFile())
    await flushPromises()
    await vi.advanceTimersByTimeAsync(autoSaveToCloudDelay)
    const latestFile = mockFile()
    project.setFile('file1.txt', latestFile)
    await flushPromises()
    if (bBackedUp) {
      vi.advanceTimersByTime(autoSaveToCloudDelay)
      await flushPromises()
    }
    expect((await backupStore.load())?.record.revision).toBe(1)
    expect(saveCloud).toHaveBeenCalledTimes(1)

    finish()
    await flushPromises()
    expect(editing.dirty).toBe(true)
    if (!bBackedUp) {
      expect(await backupStore.load()).toBeNull()
      vi.advanceTimersByTime(autoSaveToCloudDelay)
      await flushPromises()
    }
    const draft = await backupStore.load()
    expect(draft?.record.revision).toBe(2)
    expect(draft?.project.files['file1.txt']).toBe(latestFile)
    const confirmDiscardStaleBackup = vi.fn().mockResolvedValue(false)
    const { editing: reopened } = makeEditing({
      cloudData: makeCloudData('owner', 'project', 2),
      backupStore,
      uiHelpers: makeUIHelpers({ confirmDiscardStaleBackup })
    })
    await reopened.loadProject({
      reporter: new ProgressReporter(() => {}),
      signal: new AbortController().signal
    })
    expect(confirmDiscardStaleBackup).not.toHaveBeenCalled()
    expect(reopened.dirty).toBe(true)
    finishB()
    await editing.flushSaving()
    expect(saveCloud.mock.calls.map(([, , params]) => params.expectedRevision)).toEqual([1, 2])
    expect(vi.mocked(cloud.saveFiles).mock.lastCall?.[0]['file1.txt']).toBe(latestFile)
    expect(editing.dirty).toBe(false)
  })

  it('should stop retrying after a revision conflict and keep backing up edits', async () => {
    const project = makeProject()
    const backupStore = makeBackupStore()
    const error = new ApiException(ApiExceptionCode.errorProjectStateMismatch, 'Project state mismatch', {
      req: new Request('https://api.example.com/projects/owner/project', { method: 'PATCH' })
    })
    saveCloud.mockRejectedValue(error)
    const { editing } = makeEditing({ project, backupStore })
    editing.init()
    project.setFile('file1.txt', mockFile())
    await flushPromises()
    await expect(editing.flushSaving()).rejects.toBe(error)

    const latestFile = mockFile()
    project.setFile('file1.txt', latestFile)
    await flushPromises()
    await vi.advanceTimersByTimeAsync(retryAutoSaveToCloudDelay)
    expect(saveCloud).toHaveBeenCalledTimes(1)
    expect(editing.saving?.state).toBe(SavingState.Failed)
    expect(editing.dirty).toBe(true)
    expect((await backupStore.load())?.project.files['file1.txt']).toBe(latestFile)
  })

  it('cancels pending work on switching to EffectFree and resumes with the latest edit', async () => {
    const project = makeProject()
    const userQuery = makeSignedInUserQuery(makeSignedInUser('owner'))
    const { editing, backupStore } = makeEditing({ project, userQuery })
    editing.init()
    project.setDisplayName('Pending')
    await vi.advanceTimersByTimeAsync(500)
    userQuery.data.value = makeSignedInUser('viewer')
    await vi.advanceTimersByTimeAsync(2000)
    expect(editing.mode).toBe(EditingMode.EffectFree)
    expect(saveCloud).not.toHaveBeenCalled()
    expect(backupStore.save).not.toHaveBeenCalled()
    expect(editing.dirty).toBe(true)
    project.setDisplayName('Latest')
    userQuery.data.value = makeSignedInUser('owner')
    await vi.advanceTimersByTimeAsync(autoSaveToCloudDelay)
    expect(saveCloud).toHaveBeenCalledOnce()
    expect(saveCloud.mock.lastCall?.[2].displayName).toBe('Latest')
    expect(editing.dirty).toBe(false)
  })

  it('uses EffectFree without a cloud record', () => {
    const { editing } = makeEditing({ cloudData: null })
    expect(editing.mode).toBe(EditingMode.EffectFree)
  })

  it.each([true, false])('only saves existing edits when the viewer becomes the owner (edited: %s)', async (edited) => {
    const project = makeProject()
    const userQuery = makeSignedInUserQuery(makeSignedInUser('viewer'))
    const { editing, backupStore } = makeEditing({ project, userQuery })
    editing.init()
    expect(editing.mode).toBe(EditingMode.EffectFree)
    expect(editing.dirty).toBe(false)
    if (edited) project.setFile('file1.txt', mockFile('updated'))
    await vi.advanceTimersByTimeAsync(autoSaveToCloudDelay)
    expect(backupStore.save).not.toHaveBeenCalled()
    expect(saveCloud).not.toHaveBeenCalled()
    expect(editing.dirty).toBe(edited)
    expect(editing.saving).toBeNull()

    userQuery.data.value = makeSignedInUser('owner')
    await vi.advanceTimersByTimeAsync(autoSaveToCloudDelay)
    expect(editing.mode).toBe(EditingMode.AutoSave)
    expect(backupStore.save).toHaveBeenCalledTimes(edited ? 1 : 0)
    expect(saveCloud).toHaveBeenCalledTimes(edited ? 1 : 0)
    expect(editing.dirty).toBe(false)
    expect(editing.saving?.state).toBe(edited ? SavingState.Completed : undefined)
  })

  it('backs up on the first offline attempt and waits for reconnection before retrying', async () => {
    const project = makeProject()
    saveCloud.mockImplementation((owner, name, params) =>
      timeout(500).then(() => mockProjectRecordData({ owner, name, revision: params.expectedRevision + 1 }))
    )
    saveCloud.mockRejectedValueOnce(new Error('Offline'))
    const isOnline = ref(false) // Start offline
    const backupStore = makeBackupStore()
    const { editing } = makeEditing({ project, isOnline, backupStore })
    editing.init()

    expect(editing.dirty).toBe(false)
    expect(editing.saving).toBeNull()

    // Make changes to files
    project.setFile('file1.txt', mockFile('file1.txt updated'))
    await flushPromises()
    expect(editing.dirty).toBe(true)
    expect(editing.saving?.state).toBe(SavingState.Pending)
    expect(editing.saving?.error).toBeNull()

    // Local backup save should happen
    await vi.advanceTimersByTimeAsync(autoSaveToCloudDelay)
    expect(backupStore.save).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(10000)
    expect(saveCloud).toHaveBeenCalledOnce()
    expect(editing.dirty).toBe(true)
    expect(editing.saving?.state).toBe(SavingState.Failed)

    // Go online
    isOnline.value = true
    await flushPromises()

    // Now cloud save should be triggered and in progress
    expect(saveCloud).toHaveBeenCalledTimes(2)
    expect(editing.saving?.state).toBe(SavingState.InProgress)

    // Wait for save to complete
    await vi.advanceTimersByTimeAsync(500)
    expect(editing.dirty).toBe(false)
    expect(editing.saving?.state).toBe(SavingState.Completed)
  })
})

describe('CloudEditing.loadProject', () => {
  function loadContext(signal = new AbortController().signal) {
    return { reporter: new ProgressReporter(() => {}), signal }
  }

  it('should load project from cloud when no local backup exists', async () => {
    const cloudData = makeCloudData('alice', 'my-project', 1)
    const backupStore = makeBackupStore()

    const project = makeProject()
    const { editing, cloudRecord } = makeEditing({ cloudData, project, backupStore })

    const ac = new AbortController()
    await editing.loadProject(loadContext(ac.signal))

    expect(project.load).toHaveBeenCalledWith(cloudData.project, ac.signal)
    expect(editing.mode).toBe(EditingMode.AutoSave)
    expect(cloudRecord!.read).toHaveBeenCalledWith({ version: 'current' })
    expect(editing.dirty).toBe(false)
  })

  it.each([true, false])('tries recovery in EffectFree without autosaving (backup: %s)', async (hasBackup) => {
    const cloudData = makeCloudData('alice', 'my-project')
    const backupData = makeLocalBackupData('alice', 'my-project', 1)
    backupData.project.metadata.displayName = 'Local draft'
    const backupStore = makeBackupStore(hasBackup ? backupData : null)
    const { editing, cloudRecord, project } = makeEditing({
      cloudData,
      backupStore,
      userQuery: makeSignedInUserQuery(makeSignedInUser(null))
    })
    await editing.loadProject(loadContext(editing.getSignal()))
    editing.init()
    expect(editing.mode).toBe(EditingMode.EffectFree)
    expect(backupStore.load).toHaveBeenCalledOnce()
    expect(editing.dirty).toBe(hasBackup)
    if (hasBackup) {
      expect(project.displayName).toBe('Local draft')
      expect(cloudRecord!.read).not.toHaveBeenCalled()
    } else {
      expect(cloudRecord!.read).toHaveBeenCalledWith({ version: 'publishedOrCurrent' })
    }
    project.setDisplayName('Edited')
    await vi.advanceTimersByTimeAsync(autoSaveToCloudDelay)
    expect(saveCloud).not.toHaveBeenCalled()
    expect(backupStore.save).not.toHaveBeenCalled()
  })

  it.each([
    { name: 'other', discard: false },
    { name: 'other', discard: true },
    { name: 'my-project', discard: false },
    { name: 'my-project', discard: true }
  ])('ignores a late decision after cancellation ($name, discard: $discard)', async ({ name, discard }) => {
    const cloudData = makeCloudData('alice', 'my-project', 2)
    const backupStore = makeBackupStore(makeLocalBackupData('alice', name, 1))
    const project = makeProject()
    const { promise, resolve: decide } = deferred<boolean>()
    const confirm = vi.fn(() => promise)
    const uiHelpers = makeUIHelpers({ confirmDiscardOtherBackup: confirm, confirmDiscardStaleBackup: confirm })
    const { editing } = makeEditing({ cloudData, project, backupStore, uiHelpers })
    const controller = new AbortController()
    const loading = editing.loadProject(loadContext(controller.signal))
    await flushPromises()
    expect(confirm).toHaveBeenCalledOnce()
    controller.abort(new Cancelled('Switched project'))
    decide(discard)
    await expect(loading).rejects.toBe(controller.signal.reason)
    expect(uiHelpers.openProject).not.toHaveBeenCalled()
    expect(backupStore.clear).not.toHaveBeenCalled()
    expect(project.load).not.toHaveBeenCalled()
    expect(editing.saving).toBeNull()
  })

  it('falls back to cloud without deleting an unidentified backup after a read failure', async () => {
    const cloudData = makeCloudData('alice', 'my-project', 1)
    const backupStore = makeBackupStore()
    vi.mocked(backupStore.load).mockRejectedValue(new Error('Local backup load failed'))

    const project = makeProject()
    const { editing } = makeEditing({ cloudData, project, backupStore })

    const ac = new AbortController()
    await editing.loadProject(loadContext(ac.signal))

    expect(project.load).toHaveBeenCalledWith(cloudData.project, ac.signal)
    expect(backupStore.clear).not.toHaveBeenCalled()
  })

  it.each([
    { revision: 1, discard: true },
    { revision: 1, discard: false },
    { revision: 4, discard: false },
    { revision: undefined, discard: false }
  ])('should honor the choice to discard a stale draft ($revision, $discard)', async ({ revision, discard }) => {
    const cloudData = makeCloudData('alice', 'my-project', 3)
    const backupData = makeLocalBackupData('alice', 'my-project', revision)
    backupData.project.metadata.displayName = 'Stale draft'
    const backupStore = makeBackupStore(backupData)

    const project = makeProject()

    const helpers = makeUIHelpers({ confirmDiscardStaleBackup: vi.fn().mockResolvedValue(discard) })
    const { editing, cloudRecord } = makeEditing({ cloudData, project, backupStore, uiHelpers: helpers })
    await editing.loadProject(loadContext())

    expect(project.load).toHaveBeenCalledWith((discard ? cloudData : backupData).project, expect.anything())
    expect(helpers.confirmDiscardStaleBackup).toHaveBeenCalledOnce()
    expect(backupStore.clear).toHaveBeenCalledTimes(discard ? 1 : 0)
    expect(cloudRecord!.conflict != null).toBe(!discard)
    if (!discard) {
      await expect(cloudRecord!.unpublish()).rejects.toBe(cloudRecord!.conflict)
      project.setDisplayName('Continued work')
      editing.init()
      await vi.advanceTimersByTimeAsync(autoSaveToCloudDelay)
      expect((await backupStore.load())?.record.revision).toBe(revision)
      const { editing: reopened, project: reopenedProject } = makeEditing({
        cloudData,
        backupStore,
        uiHelpers: helpers
      })
      await reopened.loadProject(loadContext(reopened.getSignal()))
      expect(helpers.confirmDiscardStaleBackup).toHaveBeenCalledTimes(2)
      reopened.init()
      await flushPromises()
      expect(reopened.saving?.state).toBe(SavingState.Failed)
      expect(reopenedProject.displayName).toBe('Continued work')
      reopened.dispose()
    }
  })

  it('discards a backup from another owner and loads the cloud draft', async () => {
    const cloudData = makeCloudData('alice', 'my-project', 1)
    const backupData = makeLocalBackupData('bob', 'my-project', 2)
    const backupStore = makeBackupStore(backupData)

    const project = makeProject()
    const { editing } = makeEditing({ cloudData, project, backupStore })

    await editing.loadProject(loadContext())

    expect(backupStore.clear).toHaveBeenCalled()
    expect(project.load).toHaveBeenCalledWith(cloudData.project, expect.anything())
  })

  it('loads the cloud draft after discarding another project’s backup', async () => {
    const cloudData = makeCloudData('alice', 'my-project', 1)
    const backupData = makeLocalBackupData('alice', 'other-project', 2)
    const backupStore = makeBackupStore(backupData)

    const project = makeProject()

    const helpers = makeUIHelpers()
    vi.mocked(helpers.confirmDiscardOtherBackup).mockResolvedValue(true)

    const { editing } = makeEditing({ cloudData, project, backupStore, uiHelpers: helpers })
    await editing.loadProject(loadContext())

    expect(helpers.confirmDiscardOtherBackup).toHaveBeenCalledWith('my-project', 'other-project')
    expect(backupStore.clear).toHaveBeenCalled()
    expect(project.load).toHaveBeenCalledWith(cloudData.project, expect.anything())
  })

  it('restores an equal-revision backup as unsaved work for its owner', async () => {
    const cloudData = makeCloudData('alice', 'my-project', 1)
    const backupData = makeLocalBackupData('alice', 'my-project', 1)
    backupData.project.metadata.displayName = 'Local edits'
    const backupStore = makeBackupStore(backupData)

    const project = makeProject()

    const helpers = makeUIHelpers()

    const { editing } = makeEditing({ cloudData, project, backupStore, uiHelpers: helpers })
    await editing.loadProject(loadContext())

    editing.init()
    await flushPromises()
    expect(helpers.confirmDiscardStaleBackup).not.toHaveBeenCalled()
    expect(helpers.confirmDiscardOtherBackup).not.toHaveBeenCalled()
    expect(backupStore.clear).not.toHaveBeenCalled()
    expect(project.load).toHaveBeenCalledWith(backupData.project, expect.anything())
    expect(editing.mode).toBe(EditingMode.AutoSave)
    expect(editing.dirty).toBe(true)
    expect(editing.saving?.state).toBe(SavingState.Pending)
    expect(editing.saving?.error).toBeNull()
  })

  it('cancels loading when the user chooses to open the backed-up project', async () => {
    const cloudData = makeCloudData('alice', 'my-project', 1)
    const backupData = makeLocalBackupData('alice', 'other-project', 2)
    const backupStore = makeBackupStore(backupData)

    const project = makeProject()

    const helpers = makeUIHelpers()
    vi.mocked(helpers.confirmDiscardOtherBackup).mockResolvedValue(false)

    const { editing } = makeEditing({ cloudData, project, backupStore, uiHelpers: helpers })
    await expect(editing.loadProject(loadContext())).rejects.toThrow(Cancelled)
    expect(backupStore.clear).not.toHaveBeenCalled()
    expect(helpers.openProject).toHaveBeenCalledWith('alice', 'other-project')
    expect(project.load).not.toHaveBeenCalled()
  })
})
