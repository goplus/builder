import { GameEditorState } from '../game/editor-state'
import { ThumbnailUpdater } from '../game/thumbnail-updater'
import { createEditorFlush } from '@/components/editor/common/flush'
import { mockProjectData } from '@/models/common/cloud/test'
import { ref, type WatchSource } from 'vue'
import { afterEach, beforeEach, describe, expect, vi, it } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { timeout } from '@/utils/utils'
import { Cancelled } from '@/utils/exception'
import { ProgressReporter } from '@/utils/progress'
import { ApiException, ApiExceptionCode } from '@/apis/common/exception'
import * as aigc from '@/apis/aigc'
import { ProjectType, Visibility } from '@/apis/project'
import { mockFile, MockProject } from '@/models/common/test'
import { CloudProject, type RecoveryOptions } from '@/models/common/cloud/storage'
import * as cloud from '@/models/common/cloud/file'
import * as projectApi from '@/apis/project'
import * as db from '@/models/common/cloud/indexed-db'
import type { IndexedDBEntry } from '@/models/common/cloud/indexed-db'
import { projectMetadata, type IProject } from '@/models/project'
import { GameProject } from '@/models/game/project'
import { GuidedLessonProject } from '@/models/guided-lesson/project'
import { PlaygroundLessonProject } from '@/models/playground-lesson/project'
import { makeSignedInMock, makeSignedInUser, makeSignedInUserQuery } from '@/stores/user/test'
import { CloudEditing, EditingMode } from './editing'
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

function makeCloudSerialized(owner: string, name: string, revision = 1) {
  return {
    record: mockProjectData({ owner, name, revision }),
    project: {
      metadata: projectMetadata(ProjectType.Game, { displayName: name }),
      files: { 'main.spx': mockFile('main.spx') }
    }
  }
}
function makeLocalSerialized(owner: string, name: string, revision?: number): IndexedDBEntry {
  return { backupId: 'restored', project: makeCloudSerialized(owner, name).project, record: { owner, name, revision } }
}

function makeSave() {
  return vi.fn<typeof projectApi.updateProject>(async (owner, name, params) =>
    mockProjectData({ owner, name, revision: params.expectedRevision + 1 })
  )
}

function makeBackupStore(data: IndexedDBEntry | null = null) {
  return {
    load: vi.fn(async () => data),
    save: vi.fn(async (serialized: IndexedDBEntry, _signal?: AbortSignal) => {
      void _signal
      data = serialized
    }),
    update: vi.fn(async (_key: string, id: string, record: IndexedDBEntry['record']) => {
      if (data?.backupId === id) data.record = record
    }),
    clear: vi.fn(async () => {
      data = null
    })
  }
}

function makeUIHelpers(overrides?: Partial<RecoveryOptions>): RecoveryOptions {
  return {
    confirmDiscardOtherBackup: vi.fn().mockResolvedValue(true),
    confirmDiscardStaleBackup: vi.fn().mockResolvedValue(true),
    openProject: vi.fn(),
    ...overrides
  }
}

function makeEditing({
  project = makeProject(),
  cloudData = makeCloudSerialized('owner', 'project'),
  isOnline = () => true,
  saveCloud = makeSave(),
  backupStore = makeBackupStore(),
  uiHelpers = makeUIHelpers(),
  userQuery = makeSignedInUserQuery(makeSignedInUser(cloudData?.record.owner ?? null))
}: Partial<{
  project: IProject
  cloudData: ReturnType<typeof makeCloudSerialized> | null
  isOnline: WatchSource<boolean>
  saveCloud: ReturnType<typeof makeSave>
  backupStore: ReturnType<typeof makeBackupStore>
  uiHelpers: RecoveryOptions
  userQuery: ReturnType<typeof makeSignedInUserQuery>
}>) {
  vi.spyOn(projectApi, 'updateProject').mockImplementation(saveCloud)
  if (!project.metadata.displayName) project.setMetadata({ displayName: 'Draft' })
  vi.spyOn(db, 'loadFromIndexedDB').mockImplementation(backupStore.load)
  vi.spyOn(db, 'saveToIndexedDB').mockImplementation((_key, entry, signal) => backupStore.save(entry, signal))
  vi.spyOn(db, 'updateIndexedDBRecord').mockImplementation(backupStore.update)
  vi.spyOn(db, 'clearIndexedDB').mockImplementation(backupStore.clear)
  const cloudProject = cloudData && new CloudProject(cloudData.record)
  if (cloudProject && cloudData) {
    vi.spyOn(cloudProject, 'getProject').mockResolvedValue(cloudData.project)
    vi.spyOn(cloudProject, 'save')
  }
  return new CloudEditing(project, isOnline, makeSignedInMock(userQuery), uiHelpers, cloudProject)
}

const localBackupDelay = 1000 + 1 // 1s + 1ms

describe('Editing', () => {
  const autoSaveToCloudDelay = 1500 + 1 // 1.5s + 1ms
  const retryAutoSaveToCloudDelay = 5000 + 1 // 5s + 1ms

  beforeEach(() => {
    vi.useFakeTimers()
    vi.spyOn(cloud, 'saveFiles').mockResolvedValue({ fileCollection: {}, fileCollectionHash: 'hash' })
    vi.spyOn(cloud, 'saveFile').mockResolvedValue('https://example.com/cover.png')
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it.each([GuidedLessonProject, PlaygroundLessonProject])('autosaves lesson model %s', async (Model) => {
    const project = new Model()
    const backupStore = makeBackupStore()
    const saveCloud = makeSave()
    const editing = makeEditing({ project, backupStore, saveCloud })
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
    expect(backupStore.save).toHaveBeenCalledWith(
      expect.objectContaining({ project: expected }),
      expect.any(AbortSignal)
    )
    expect(editing.cloudProject!.save).toHaveBeenCalledWith(expected, expect.any(AbortSignal))
    expect(editing.cloudProject?.projectData.id).toBe('project-id')
    expect(editing.dirty).toBe(false)
    editing.dispose()
    project.dispose()
  })

  it('does not dirty a game when binding the viewer, and saves one automatic cover without a history step', async () => {
    const project = new GameProject()
    const original = mockFile('old.png')
    const updated = mockFile('new.png')
    project.setThumbnail(original)
    const saveCloud = makeSave()
    const editing = makeEditing({ project, saveCloud })
    editing.startEditing()
    const updater = new ThumbnailUpdater(project)
    updater.disposeOnSignal(editing.getSignal())
    const history = new History(project, editing.mutex)
    const take = vi.fn(async () => updated)
    const unbind = updater.bindScreenshotTaker(take)
    await vi.advanceTimersByTimeAsync(2500)
    expect(editing.dirty).toBe(false)
    expect(take).not.toHaveBeenCalled()
    expect(saveCloud).not.toHaveBeenCalled()
    unbind()
    updater.bindScreenshotTaker(take)
    await history.doAction({ name: { en: 'Edit', zh: '编辑' } }, () => project.stage.setCode('println "changed"'))
    await createEditorFlush(editing, () => updater.flush()).flushSaving()
    expect(project.thumbnail).toBe(updated)
    await vi.advanceTimersByTimeAsync(5000)
    expect(take).toHaveBeenCalledOnce()
    expect(saveCloud).toHaveBeenCalledOnce()
    expect(vi.mocked(editing.cloudProject!.save).mock.lastCall?.[0].metadata.thumbnail).toBe(updated)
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
    const saveCloud = makeSave()
    const editing = makeEditing({ project, saveCloud })
    editing.startEditing()
    const updater = new ThumbnailUpdater(project)
    updater.disposeOnSignal(editing.getSignal())
    const editor = createEditorFlush(editing, () => updater.flush())
    const cover = mockFile('cover.png')
    let finish!: () => void
    const pending = new Promise<void>((resolve) => (finish = resolve))
    const take = vi.fn(async () => {
      await pending
      return cover
    })
    updater.bindScreenshotTaker(take)
    const first = editor.flushEdits()
    const second = editor.flushEdits()
    await vi.advanceTimersByTimeAsync(0)
    expect(take).toHaveBeenCalledOnce()
    finish()
    await Promise.all([first, second])
    expect(project.thumbnail).toBe(cover)
    expect(editing.dirty).toBe(true)
    expect(saveCloud).not.toHaveBeenCalled()
    await editor.flushSaving()
    expect(take).toHaveBeenCalledOnce()
    expect(saveCloud).toHaveBeenCalledOnce()
    editing.dispose()
    project.dispose()
  })

  it('saves edits without a viewer or when a missing cover cannot be generated', async () => {
    const project = new GameProject()
    const saveCloud = makeSave()
    const editing = makeEditing({ project, saveCloud })
    editing.startEditing()
    const updater = new ThumbnailUpdater(project)
    updater.disposeOnSignal(editing.getSignal())
    const editor = createEditorFlush(editing, () => updater.flush())
    project.setDisplayName('Without viewer')
    await editor.flushSaving()
    expect(saveCloud).toHaveBeenCalledOnce()
    const take = vi.fn().mockRejectedValue(new Error('No screenshot available'))
    updater.bindScreenshotTaker(take)
    project.setDisplayName('Unavailable cover')
    await editor.flushSaving()
    expect(take).toHaveBeenCalledOnce()
    expect(saveCloud).toHaveBeenCalledTimes(2)
    expect(vi.mocked(editing.cloudProject!.save).mock.lastCall?.[0].metadata).toMatchObject({
      displayName: 'Unavailable cover',
      thumbnail: null
    })
    expect(editing.dirty).toBe(false)
    editing.dispose()
    project.dispose()
  })

  it('saves and leaves without waiting for AI, then autosaves the generated description', async () => {
    const project = new GameProject()
    let complete!: (value: string) => void
    const generate = vi
      .spyOn(aigc, 'generateProjectDescription')
      .mockImplementation(() => new Promise<string>((resolve) => (complete = resolve)))
    const saveCloud = makeSave()
    const editing = makeEditing({ project, saveCloud })
    const editor = new GameEditorState(project, editing, new History(project, editing.mutex), { username: 'owner' })
    try {
      editing.startEditing()
      project.stage.setCode('var player ai.Player')
      await vi.advanceTimersByTimeAsync(1100)
      expect(generate).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(500)
      await vi.waitFor(() => expect(generate).toHaveBeenCalledOnce())
      await editor.flushSaving()
      expect(saveCloud).toHaveBeenCalledOnce()
      expect(vi.mocked(editing.cloudProject!.save).mock.lastCall?.[0].metadata.aiDescription).toBeNull()
      expect(editing.dirty).toBe(false)
      const exported = editor.export()
      await flushPromises()
      complete('Summary')
      expect((await exported).metadata.aiDescription).toBe('Summary')
      expect(editing.dirty).toBe(true)
      expect(editor.history.getUndoAction()).toBeNull()
      await vi.advanceTimersByTimeAsync(1600)
      expect(vi.mocked(editing.cloudProject!.save).mock.lastCall?.[0].metadata).toMatchObject({
        aiDescription: 'Summary',
        aiDescriptionHash: expect.any(String)
      })
      project.stage.setCode('var player ai.Player\nprintln "edit"')
      await vi.advanceTimersByTimeAsync(5000)
      expect(generate).toHaveBeenCalledOnce()
      expect(saveCloud).toHaveBeenCalledTimes(3)
      expect(editing.dirty).toBe(false)
    } finally {
      editor.dispose()
      editing.dispose()
      project.dispose()
    }
  })

  it('fills a missing AI description in an untouched game even with a revision conflict', async () => {
    const project = new GameProject()
    project.stage.setCode('var player ai.Player')
    const editing = makeEditing({ project })
    const generate = vi.spyOn(aigc, 'generateProjectDescription').mockResolvedValue('Recovered')
    vi.spyOn(editing.cloudProject!, 'conflict', 'get').mockReturnValue(new Cancelled('conflict'))
    const editor = new GameEditorState(project, editing, new History(project, editing.mutex), { username: 'owner' })
    try {
      editing.startEditing()
      expect(editing.dirty).toBe(false)
      await vi.advanceTimersByTimeAsync(1600)
      await vi.waitFor(() => expect(project.aiDescription).toBe('Recovered'))
      expect(generate).toHaveBeenCalledOnce()
      expect(editing.dirty).toBe(true)
      expect(editing.cloudProject!.save).not.toHaveBeenCalled()
    } finally {
      editor.dispose()
      editing.dispose()
      project.dispose()
    }
  })

  it('can edit during AI generation and discards a stale result', async () => {
    const project = new GameProject()
    const editing = makeEditing({ project })
    const history = new History(project, editing.mutex)
    const editor = new GameEditorState(project, editing, history, { username: 'owner' })
    let complete!: (value: string) => void
    const generate = vi
      .spyOn(aigc, 'generateProjectDescription')
      .mockImplementationOnce(() => new Promise<string>((resolve) => (complete = resolve)))
      .mockResolvedValue('Current')
    try {
      editing.startEditing()
      project.stage.setCode('var player ai.Player')
      await vi.advanceTimersByTimeAsync(1600)
      await vi.waitFor(() => expect(generate).toHaveBeenCalledOnce())
      await history.doAction({ name: { en: 'Rename', zh: '改名' } }, () => project.setDisplayName('Updated'))
      complete('Stale')
      await flushPromises()
      expect(project.aiDescription).toBeNull()
      await vi.advanceTimersByTimeAsync(1600)
      await vi.waitFor(() => expect(project.aiDescription).toBe('Current'))
      expect(generate).toHaveBeenCalledTimes(2)
    } finally {
      editor.dispose()
      editing.dispose()
      project.dispose()
    }
  })

  it('backs up offline without AI and ignores a generation that outlives the editor', async () => {
    const project = new GameProject()
    const online = ref(false)
    const backupStore = makeBackupStore()
    const editing = makeEditing({ project, isOnline: online, backupStore })
    const editor = new GameEditorState(project, editing, new History(project, editing.mutex), { username: 'owner' })
    let finish!: (value: string) => void
    const generate = vi
      .spyOn(aigc, 'generateProjectDescription')
      .mockImplementationOnce(() => new Promise<string>((resolve) => (finish = resolve)))
    try {
      editing.startEditing()
      project.stage.setCode('var player ai.Player')
      await vi.advanceTimersByTimeAsync(3000)
      expect(backupStore.save).toHaveBeenCalledOnce()
      expect(generate).not.toHaveBeenCalled()
      online.value = true
      await vi.advanceTimersByTimeAsync(1600)
      await vi.waitFor(() => expect(generate).toHaveBeenCalledOnce())
      await editor.flushSaving()
      editor.dispose()
      editing.dispose()
      finish('Too late')
      await flushPromises()
      expect(project.aiDescription).toBeNull()
      expect(project.aiDescriptionHash).toBeNull()
    } finally {
      editor.dispose()
      editing.dispose()
      project.dispose()
    }
  })

  it('autosaves while the editor waits for a screenshot, then saves the cover', async () => {
    const project = new GameProject()
    const saveCloud = makeSave()
    const editing = makeEditing({ project, saveCloud })
    editing.startEditing()
    const updater = new ThumbnailUpdater(project)
    updater.disposeOnSignal(editing.getSignal())
    const editor = createEditorFlush(editing, () => updater.flush())
    const cover = mockFile('cover.png')
    let finish!: () => void
    const pending = new Promise<void>((resolve) => (finish = resolve))
    const capture = vi.fn(async () => {
      await pending
      return cover
    })
    updater.bindScreenshotTaker(capture)
    project.stage.setCode('println "edit"')
    const saving = editor.flushSaving()
    await vi.advanceTimersByTimeAsync(0)
    expect(capture).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(1500)
    const save = vi.mocked(editing.cloudProject!.save)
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
    const saveCloud = makeSave()
    const editing = makeEditing({ project, saveCloud })
    editing.startEditing()
    const files = project.exportFiles()
    project.setDisplayName('Metadata only')
    expect(editing.dirty).toBe(true)
    await editing.flushSaving()
    expect(editing.dirty).toBe(false)
    expect(project.exportFiles()).toBe(files)
    expect(saveCloud.mock.lastCall?.[2].displayName).toBe('Metadata only')
    vi.spyOn(projectApi, 'updateProject').mockResolvedValueOnce(
      mockProjectData({ revision: 2, name: 'new-name', visibility: Visibility.Public, releaseCount: 1 })
    )
    await editing.cloudProject!.rename('new-name')
    await vi.advanceTimersByTimeAsync(10000)
    expect(saveCloud).toHaveBeenCalledOnce()
    expect(editing.dirty).toBe(false)
    project.setDescription('Changed again')
    await vi.advanceTimersByTimeAsync(1600)
    expect(saveCloud).toHaveBeenCalledTimes(2)
    expect(vi.mocked(editing.cloudProject!.save).mock.lastCall?.[0].metadata).not.toHaveProperty('revision')
    expect(saveCloud).toHaveBeenLastCalledWith(
      'owner',
      'new-name',
      expect.objectContaining({
        description: 'Changed again',
        expectedRevision: 2,
        visibility: Visibility.Public
      })
    )
    editing.dispose()
    project.dispose()
  })

  it('keeps B dirty until a second write commits against the revision returned for A', async () => {
    const project = new GameProject()
    const saveCloud = makeSave()
    const editing = makeEditing({ project, saveCloud, cloudData: makeCloudSerialized('owner', 'name', 5) })
    editing.startEditing()
    let finishA!: () => void
    let finishB!: () => void
    vi.mocked(saveCloud)
      .mockImplementationOnce(async () => {
        await new Promise<void>((resolve) => (finishA = resolve))
        return mockProjectData({ revision: 6 })
      })
      .mockImplementationOnce(async () => {
        await new Promise<void>((resolve) => (finishB = resolve))
        return mockProjectData({ revision: 7 })
      })
    project.setDisplayName('A')
    await vi.advanceTimersByTimeAsync(1600)
    expect(saveCloud).toHaveBeenCalledOnce()
    const cover = mockFile('new.png')
    project.setMetadata({ displayName: 'B', thumbnail: cover, aiDescription: 'summary', aiDescriptionHash: 'hash' })
    const flushed = vi.fn()
    const wait = editing.flushSaving().then(flushed)
    finishA()
    await flushPromises()
    expect(project.displayName).toBe('B')
    expect(editing.cloudProject?.projectData.revision).toBe(6)
    expect(project.thumbnail).toBe(cover)
    expect(editing.dirty).toBe(true)
    expect(flushed).not.toHaveBeenCalled()
    expect(saveCloud.mock.calls.map(([, , params]) => params)).toMatchObject([
      { displayName: 'A', expectedRevision: 5 },
      { displayName: 'B', expectedRevision: 6 }
    ])
    expect(vi.mocked(editing.cloudProject!.save).mock.lastCall?.[0].metadata).toMatchObject({
      thumbnail: cover,
      aiDescription: 'summary',
      aiDescriptionHash: 'hash'
    })
    finishB()
    await wait
    expect(editing.cloudProject?.projectData.revision).toBe(7)
    expect(editing.dirty).toBe(false)
    await vi.advanceTimersByTimeAsync(10000)
    expect(saveCloud).toHaveBeenCalledTimes(2)
    editing.dispose()
    project.dispose()
  })

  it('does not advance an older backup when writing the next backup failed', async () => {
    const project = new GameProject()
    const backupStore = makeBackupStore()
    let finish!: () => void
    const saveCloud = makeSave().mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => (finish = resolve))
      return mockProjectData({ revision: 6 })
    })
    const editing = makeEditing({ project, backupStore, saveCloud, cloudData: makeCloudSerialized('owner', 'name', 5) })
    try {
      editing.startEditing()
      project.setDisplayName('A')
      await vi.advanceTimersByTimeAsync(1600)
      backupStore.save.mockRejectedValueOnce(new Error('Backup failed'))
      project.setDisplayName('B')
      await vi.advanceTimersByTimeAsync(1100)
      expect(backupStore.save).toHaveBeenCalledTimes(2)
      finish()
      await flushPromises()
      expect(editing.cloudProject?.projectData.revision).toBe(6)
      expect(editing.dirty).toBe(true)
      expect((await backupStore.load())?.record.revision).toBe(5)
      await editing.flushSaving()
      expect(editing.dirty).toBe(false)
      expect(await backupStore.load()).toBeNull()
    } finally {
      editing.dispose()
      project.dispose()
    }
  })

  it('does not schedule a backup or upload for an intermediate transaction state', async () => {
    const project = new GuidedLessonProject()
    const backupStore = makeBackupStore()
    const saveCloud = makeSave()
    const editing = makeEditing({ project, backupStore, saveCloud })
    const history = new History(project, editing.mutex)
    editing.startEditing()
    let finish!: () => void
    const action = history.doAction({ name: { en: 'Edit', zh: '编辑' } }, async () => {
      project.setPrompt('Intermediate')
      await new Promise<void>((resolve) => (finish = resolve))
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
    const first = new GuidedLessonProject()
    const second = new GuidedLessonProject()
    const saveCloud = makeSave()
    const a = makeEditing({ project: first, saveCloud })
    const b = makeEditing({ project: second, saveCloud })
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
    expect(saveCloud).toHaveBeenCalledOnce()
    expect(saveCloud.mock.lastCall?.[2].displayName).toBe('Other tab')
    expect(b.mutex).not.toBe(a.mutex)
    finish()
    await Promise.all([edit, flush])
    expect(saveCloud).toHaveBeenCalledTimes(2)
    expect(saveCloud.mock.lastCall?.[2].displayName).toBe('Final')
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
    expect(editing.saving).toBe(false)
    editing.dispose()
    await expect(editing.flushSaving()).rejects.toBeInstanceOf(Cancelled)
  })

  it('should do auto-save correctly', async () => {
    const saveCloud = makeSave()
    vi.mocked(saveCloud).mockImplementation((owner, name, params) =>
      timeout(500).then(() => mockProjectData({ owner, name, revision: params.expectedRevision + 1 }))
    )
    const backupStore = makeBackupStore()
    vi.mocked(backupStore.save).mockImplementation((_serialized: IndexedDBEntry, signal?: AbortSignal) =>
      timeout(100, signal)
    )
    const project = makeProject()
    const editing = makeEditing({ project, backupStore, saveCloud })
    editing.startEditing()

    expect(editing.mode).toBe(EditingMode.AutoSave)
    expect(editing.dirty).toBe(false)
    expect(editing.saving).toBe(false)

    project.setFile('file1.txt', mockFile('file1.txt updated'))
    await flushPromises()
    expect(editing.dirty).toBe(true)
    expect(editing.saving).toBe(false)
    expect(editing.savingError).toBeNull()

    vi.advanceTimersByTime(localBackupDelay)
    await flushPromises()
    expect(backupStore.save).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(autoSaveToCloudDelay - localBackupDelay + 1)
    await flushPromises()
    expect(saveCloud).toHaveBeenCalledTimes(1)
    expect(editing.saving).toBe(true)

    vi.advanceTimersByTime(500)
    await flushPromises()
    expect(editing.dirty).toBe(false)
    expect(editing.saving).toBe(false)
    expect(backupStore.clear).toHaveBeenCalledTimes(1)
  })

  // https://github.com/goplus/builder/pull/794#discussion_r1728120369
  it('should handle failed auto-save-to-cloud correctly', async () => {
    const project = makeProject()
    const saveCloud = makeSave()
    vi.mocked(saveCloud)
      .mockRejectedValueOnce(new Error('Cloud save failed'))
      .mockRejectedValueOnce(new Error('Cloud save failed again'))
      .mockResolvedValue(mockProjectData())
    const editing = makeEditing({ project, saveCloud })
    editing.startEditing()

    project.setFile('file1.txt', mockFile('file1.txt updated'))
    await flushPromises()

    vi.advanceTimersByTime(autoSaveToCloudDelay)
    await flushPromises()
    expect(saveCloud).toHaveBeenCalledTimes(1)
    expect(editing.savingError).not.toBeNull()
    expect(editing.savingError).toBeInstanceOf(Error)

    vi.advanceTimersByTime(retryAutoSaveToCloudDelay)
    await flushPromises()
    expect(saveCloud).toHaveBeenCalledTimes(2)
    expect(editing.savingError).not.toBeNull()

    vi.advanceTimersByTime(retryAutoSaveToCloudDelay)
    await flushPromises()
    expect(saveCloud).toHaveBeenCalledTimes(3)
    expect(editing.dirty).toBe(false)
    expect(editing.saving).toBe(false)
  })

  it('should reuse an in-progress save when flushing', async () => {
    const project = makeProject()
    const saveCloud = makeSave()
    vi.mocked(saveCloud).mockImplementation((owner, name, params) =>
      timeout(500).then(() => mockProjectData({ owner, name, revision: params.expectedRevision + 1 }))
    )
    const editing = makeEditing({ project, saveCloud })
    editing.startEditing()

    project.setFile('file1.txt', mockFile('file1.txt updated'))
    await flushPromises()
    vi.advanceTimersByTime(autoSaveToCloudDelay)
    await flushPromises()

    const flushPromise = editing.flushSaving()
    expect(saveCloud).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(500)
    await expect(flushPromise).resolves.toBeUndefined()
    expect(saveCloud).toHaveBeenCalledTimes(1)
  })

  it('should retry a failed save when flushing', async () => {
    const project = makeProject()
    const saveCloud = makeSave()
    vi.mocked(saveCloud).mockRejectedValueOnce(new Error('Cloud save failed')).mockResolvedValue(mockProjectData())
    const editing = makeEditing({ project, saveCloud })
    editing.startEditing()

    project.setFile('file1.txt', mockFile('file1.txt updated'))
    await flushPromises()
    vi.advanceTimersByTime(autoSaveToCloudDelay)
    await flushPromises()
    expect(editing.savingError).not.toBeNull()

    await expect(editing.flushSaving()).resolves.toBeUndefined()
    expect(saveCloud).toHaveBeenCalledTimes(2)
    expect(editing.saving).toBe(false)
    expect(editing.dirty).toBe(false)
    await vi.advanceTimersByTimeAsync(retryAutoSaveToCloudDelay)
    expect(saveCloud).toHaveBeenCalledTimes(2)
  })

  it('should stop retrying after it is disposed following a failed save', async () => {
    const project = makeProject()
    const saveCloud = makeSave()
    vi.mocked(saveCloud).mockRejectedValue(new Error('Cloud save failed'))
    const editing = makeEditing({ project, saveCloud })
    editing.startEditing()

    project.setFile('file1.txt', mockFile('file1.txt updated'))
    await flushPromises()
    vi.advanceTimersByTime(autoSaveToCloudDelay)
    await flushPromises()
    expect(editing.savingError).not.toBeNull()

    editing.dispose()
    vi.advanceTimersByTime(retryAutoSaveToCloudDelay)
    await flushPromises()
    expect(saveCloud).toHaveBeenCalledTimes(1)
  })

  it('ignores a dispatched save that returns after the session has closed', async () => {
    const project = makeProject()
    const saveCloud = makeSave()
    let finish!: () => void
    vi.mocked(saveCloud).mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => (finish = resolve))
      return mockProjectData({ revision: 2 })
    })
    const editing = makeEditing({ project, saveCloud })
    editing.startEditing()
    project.setMetadata({ displayName: 'Changed' })
    const flush = editing.flushSaving()
    await flushPromises()
    expect(saveCloud).toHaveBeenCalledOnce()
    editing.dispose()
    finish()
    await expect(flush).rejects.toBeInstanceOf(Cancelled)
    expect(editing.cloudProject?.projectData.revision).toBe(1)
    expect(editing.dirty).toBe(true)
  })

  it('should cancel pending saving when editing is disposed', async () => {
    const project = makeProject()
    const saveCloud = makeSave()
    const backupStore = makeBackupStore()
    const editing = makeEditing({ project, backupStore, saveCloud })
    editing.startEditing()

    project.setFile('file1.txt', mockFile('file1.txt updated'))
    await flushPromises()

    editing.dispose()
    vi.advanceTimersByTime(autoSaveToCloudDelay)
    await flushPromises()
    expect(backupStore.save).toHaveBeenCalledTimes(0)
    expect(saveCloud).toHaveBeenCalledTimes(0)
  })

  it('should only save the latest edit when a save is still pending', async () => {
    const project = makeProject()
    const saveCloud = makeSave()
    const backupStore = makeBackupStore()
    const editing = makeEditing({ project, backupStore, saveCloud })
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
    expect(editing.saving).toBe(false)
    expect(backupStore.save).toHaveBeenCalledTimes(1)
    expect(saveCloud).toHaveBeenCalledTimes(1)
  })

  it.each([false, true])('should use the committed revision of a superseded save (cached: %s)', async (cached) => {
    const project = makeProject()
    const saveCloud = makeSave()
    const backupStore = makeBackupStore()
    let finish!: () => void
    const inFlight = new Promise<void>((resolve) => (finish = resolve))
    vi.mocked(saveCloud).mockImplementationOnce(async () => {
      await inFlight
      return mockProjectData({ revision: 2 })
    })
    const editing = makeEditing({ project, saveCloud, backupStore })
    editing.startEditing()
    project.setFile('file1.txt', mockFile())
    await flushPromises()
    vi.advanceTimersByTime(autoSaveToCloudDelay)
    await flushPromises()
    const latestFile = mockFile()
    project.setFile('file1.txt', latestFile)
    await flushPromises()
    if (cached) {
      vi.advanceTimersByTime(localBackupDelay)
      await flushPromises()
    }
    expect((await backupStore.load())?.record.revision).toBe(1)
    expect(saveCloud).toHaveBeenCalledTimes(1)

    finish()
    await flushPromises()
    const draft = await backupStore.load()
    expect(draft?.record.revision).toBe(2)
    expect(draft?.project.files['file1.txt']).toBe(latestFile)
    const confirmDiscardStaleBackup = vi.fn().mockResolvedValue(false)
    const reopened = makeEditing({
      cloudData: makeCloudSerialized('owner', 'project', 2),
      saveCloud,
      backupStore,
      uiHelpers: makeUIHelpers({ confirmDiscardStaleBackup })
    })
    await reopened.loadProject({
      reporter: new ProgressReporter(() => {}),
      signal: new AbortController().signal
    })
    expect(confirmDiscardStaleBackup).not.toHaveBeenCalled()
    expect(reopened.dirty).toBe(true)
    await editing.flushSaving()
    expect(saveCloud.mock.calls.map(([, , params]) => params.expectedRevision)).toEqual([1, 2])
    expect(vi.mocked(editing.cloudProject!.save).mock.lastCall?.[0].files['file1.txt']).toBe(latestFile)
    expect(editing.dirty).toBe(false)
  })

  it('should stop retrying after a revision conflict and keep backing up edits', async () => {
    const project = makeProject()
    const saveCloud = makeSave()
    const backupStore = makeBackupStore()
    const error = new ApiException(ApiExceptionCode.errorProjectStateMismatch, 'Project state mismatch', {
      req: new Request('https://api.example.com/projects/owner/project', { method: 'PATCH' })
    })
    vi.mocked(saveCloud).mockRejectedValue(error)
    const editing = makeEditing({ project, saveCloud, backupStore })
    editing.startEditing()
    project.setFile('file1.txt', mockFile())
    await flushPromises()
    await expect(editing.flushSaving()).rejects.toBe(error)

    const latestFile = mockFile()
    project.setFile('file1.txt', latestFile)
    await flushPromises()
    vi.advanceTimersByTime(retryAutoSaveToCloudDelay)
    await flushPromises()
    expect(saveCloud).toHaveBeenCalledTimes(1)
    expect(editing.savingError).not.toBeNull()
    expect(editing.dirty).toBe(true)
    expect((await backupStore.load())?.project.files['file1.txt']).toBe(latestFile)
  })

  it('should not trigger auto-save for effect-free mode', async () => {
    const project = makeProject()
    const saveCloud = makeSave()
    const backupStore = makeBackupStore()
    const editing = makeEditing({
      project,
      backupStore,
      saveCloud,
      userQuery: makeSignedInUserQuery(makeSignedInUser('different-user')) // Not the owner
    })
    editing.startEditing()

    expect(editing.mode).toBe(EditingMode.EffectFree)
    expect(editing.dirty).toBe(false)
    expect(editing.saving).toBe(false)

    // Make changes to files
    project.setFile('file1.txt', mockFile('file1.txt updated'))
    await flushPromises()

    // Advance time to when auto-save would normally trigger
    vi.advanceTimersByTime(localBackupDelay)
    await flushPromises()
    vi.advanceTimersByTime(autoSaveToCloudDelay)
    await flushPromises()

    // Auto-save should not have been triggered
    expect(backupStore.save).toHaveBeenCalledTimes(0)
    expect(saveCloud).toHaveBeenCalledTimes(0)
    expect(editing.dirty).toBe(true) // Files are dirty, but no saving is triggered
    expect(editing.saving).toBe(false)
  })

  it('should update mode and trigger auto-save when signed-in username changes to owner', async () => {
    const project = makeProject()
    const saveCloud = makeSave()
    const backupStore = makeBackupStore()
    const userQuery = makeSignedInUserQuery(makeSignedInUser('different-user'))
    const editing = makeEditing({
      project,
      backupStore,
      saveCloud,
      userQuery
    })
    editing.startEditing()

    expect(editing.mode).toBe(EditingMode.EffectFree)

    project.setFile('file1.txt', mockFile('file1.txt updated'))
    await flushPromises()
    vi.advanceTimersByTime(autoSaveToCloudDelay)
    await flushPromises()
    expect(saveCloud).toHaveBeenCalledTimes(0)

    userQuery.data.value = makeSignedInUser('owner')
    await flushPromises()
    expect(editing.mode).toBe(EditingMode.AutoSave)

    vi.advanceTimersByTime(localBackupDelay)
    await flushPromises()
    expect(backupStore.save).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(autoSaveToCloudDelay - localBackupDelay + 1)
    await flushPromises()
    expect(saveCloud).toHaveBeenCalledTimes(1)
  })

  it('should not trigger auto-save when mode changes without dirty files', async () => {
    const project = makeProject()
    const saveCloud = makeSave()
    const backupStore = makeBackupStore()
    const userQuery = makeSignedInUserQuery(makeSignedInUser('different-user'))
    const editing = makeEditing({
      project,
      backupStore,
      saveCloud,
      userQuery
    })
    editing.startEditing()

    expect(editing.mode).toBe(EditingMode.EffectFree)

    userQuery.data.value = makeSignedInUser('owner')
    await flushPromises()

    expect(editing.mode).toBe(EditingMode.AutoSave)

    vi.advanceTimersByTime(autoSaveToCloudDelay)
    await flushPromises()
    expect(backupStore.save).toHaveBeenCalledTimes(0)
    expect(saveCloud).toHaveBeenCalledTimes(0)
    expect(editing.saving).toBe(false)
  })

  it('should wait for online when during auto-save', async () => {
    const project = makeProject()
    const saveCloud = makeSave()
    vi.mocked(saveCloud).mockImplementation((owner, name, params) =>
      timeout(500).then(() => mockProjectData({ owner, name, revision: params.expectedRevision + 1 }))
    )
    const isOnline = ref(false) // Start offline
    const backupStore = makeBackupStore()
    const editing = makeEditing({ project, isOnline, backupStore, saveCloud })
    editing.startEditing()

    expect(editing.dirty).toBe(false)
    expect(editing.saving).toBe(false)

    // Make changes to files
    project.setFile('file1.txt', mockFile('file1.txt updated'))
    await flushPromises()
    expect(editing.dirty).toBe(true)
    expect(editing.saving).toBe(false)
    expect(editing.savingError).toBeNull()

    // Local backup save should happen
    vi.advanceTimersByTime(localBackupDelay)
    await flushPromises()
    expect(backupStore.save).toHaveBeenCalledTimes(1)

    // Advance time past cloud save delay, but still offline
    vi.advanceTimersByTime(autoSaveToCloudDelay - localBackupDelay + 1)
    await flushPromises()

    // Cloud save should not have been called yet because we're offline
    expect(saveCloud).toHaveBeenCalledTimes(0)
    expect(editing.dirty).toBe(true)
    expect(editing.saving).toBe(false)
    expect(editing.savingError).toBeNull()

    // Go online
    isOnline.value = true
    await flushPromises()

    // Now cloud save should be triggered and in progress
    expect(saveCloud).toHaveBeenCalledTimes(1)
    expect(editing.saving).toBe(true)

    // Wait for save to complete
    vi.advanceTimersByTime(500)
    await flushPromises()
    expect(editing.dirty).toBe(false)
    expect(editing.saving).toBe(false)
  })
})

describe('Editing.loadProject', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  function makeReporter() {
    return new ProgressReporter(() => {})
  }

  it('should load project from cloud when no local backup exists', async () => {
    const cloudData = makeCloudSerialized('alice', 'my-project', 1)
    const backupStore = makeBackupStore()

    const project = makeProject()
    const editing = makeEditing({ cloudData, project, backupStore })

    const ac = new AbortController()
    await editing.loadProject({ reporter: makeReporter(), signal: ac.signal })

    expect(project.load).toHaveBeenCalledWith(cloudData.project, ac.signal)
  })

  it('falls back to cloud without deleting an unidentified backup after a read failure', async () => {
    const cloudData = makeCloudSerialized('alice', 'my-project', 1)
    const backupStore = makeBackupStore()
    vi.mocked(backupStore.load).mockRejectedValue(new Error('Local backup load failed'))

    const project = makeProject()
    const editing = makeEditing({ cloudData, project, backupStore })

    const ac = new AbortController()
    await editing.loadProject({ reporter: makeReporter(), signal: ac.signal })

    expect(project.load).toHaveBeenCalledWith(cloudData.project, ac.signal)
    expect(backupStore.clear).not.toHaveBeenCalled()
  })

  it.each([
    { revision: 1, discard: true },
    { revision: 1, discard: false },
    { revision: 4, discard: false },
    { revision: undefined, discard: false }
  ])('should honor the choice to discard a stale draft ($revision, $discard)', async ({ revision, discard }) => {
    const cloudData = makeCloudSerialized('alice', 'my-project', 3)
    const localData = makeLocalSerialized('alice', 'my-project', revision)
    const backupStore = makeBackupStore(localData)

    const project = makeProject()

    const helpers = makeUIHelpers({ confirmDiscardStaleBackup: vi.fn().mockResolvedValue(discard) })
    const editing = makeEditing({ cloudData, project, backupStore, uiHelpers: helpers })
    await editing.loadProject({ reporter: makeReporter(), signal: new AbortController().signal })

    expect(project.load).toHaveBeenCalledWith((discard ? cloudData : localData).project, expect.anything())
    expect(helpers.confirmDiscardStaleBackup).toHaveBeenCalledOnce()
    expect(backupStore.clear).toHaveBeenCalledTimes(discard ? 1 : 0)
    expect(editing.conflict != null).toBe(!discard)
    if (!discard) {
      await expect(editing.cloudProject!.unpublish()).rejects.toBe(editing.conflict)
      project.setMetadata({ displayName: 'Continued work' })
      editing.startEditing()
      await vi.advanceTimersByTimeAsync(localBackupDelay)
      expect((await backupStore.load())?.record.revision).toBe(revision)
      const reopened = makeEditing({ cloudData, backupStore, uiHelpers: helpers })
      await reopened.loadProject({ reporter: makeReporter(), signal: reopened.getSignal() })
      expect(helpers.confirmDiscardStaleBackup).toHaveBeenCalledTimes(2)
      expect(reopened.conflict).not.toBeNull()
      expect(reopened.project.metadata.displayName).toBe('Continued work')
      reopened.dispose()
    }
    editing.dispose()
  })

  it('should clear cache and load from cloud when cache owner mismatches', async () => {
    const cloudData = makeCloudSerialized('alice', 'my-project', 1)
    const localData = makeLocalSerialized('bob', 'my-project', 2)
    const backupStore = makeBackupStore(localData)

    const project = makeProject()
    const editing = makeEditing({ cloudData, project, backupStore })

    await editing.loadProject({ reporter: makeReporter(), signal: new AbortController().signal })

    expect(backupStore.clear).toHaveBeenCalled()
    expect(project.load).toHaveBeenCalledWith(cloudData.project, expect.anything())
  })

  it('should clear cache and load from cloud when cache name mismatches', async () => {
    const cloudData = makeCloudSerialized('alice', 'my-project', 1)
    const localData = makeLocalSerialized('alice', 'other-project', 2)
    const backupStore = makeBackupStore(localData)

    const project = makeProject()

    const helpers = makeUIHelpers()
    vi.mocked(helpers.confirmDiscardOtherBackup).mockResolvedValue(true)

    const editing = makeEditing({ cloudData, project, backupStore, uiHelpers: helpers })
    await editing.loadProject({ reporter: makeReporter(), signal: new AbortController().signal })

    expect(helpers.confirmDiscardOtherBackup).toHaveBeenCalledWith('my-project', 'other-project')
    expect(backupStore.clear).toHaveBeenCalled()
    expect(project.load).toHaveBeenCalledWith(cloudData.project, expect.anything())
  })

  it('restores cached work for the canonical project name', async () => {
    const cloudData = makeCloudSerialized('alice', 'my-project', 1)
    const localData = makeLocalSerialized('alice', 'my-project', 1)
    const backupStore = makeBackupStore(localData)

    const project = makeProject()

    const helpers = makeUIHelpers()

    const editing = makeEditing({ cloudData, project, backupStore, uiHelpers: helpers })
    await editing.loadProject({ reporter: makeReporter(), signal: new AbortController().signal })

    expect(helpers.confirmDiscardOtherBackup).not.toHaveBeenCalled()
    expect(backupStore.clear).not.toHaveBeenCalled()
    expect(project.load).toHaveBeenCalledWith(localData.project, expect.anything())
  })

  it('should open cached project and throw Cancelled when user chooses cached project over target', async () => {
    const cloudData = makeCloudSerialized('alice', 'my-project', 1)
    const localData = makeLocalSerialized('alice', 'cached-project', 2)
    const backupStore = makeBackupStore(localData)

    const project = makeProject()

    const helpers = makeUIHelpers()
    vi.mocked(helpers.confirmDiscardOtherBackup).mockResolvedValue(false)

    const editing = makeEditing({ cloudData, project, backupStore, uiHelpers: helpers })
    await expect(
      editing.loadProject({ reporter: makeReporter(), signal: new AbortController().signal })
    ).rejects.toThrow(Cancelled)
    expect(backupStore.clear).not.toHaveBeenCalled()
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
    const backupStore = makeBackupStore(localData)

    const project = makeProject()
    const editing = makeEditing({
      cloudData,
      project,
      backupStore,
      userQuery: makeSignedInUserQuery(makeSignedInUser('alice'))
    })

    const ac = new AbortController()
    await editing.loadProject({ reporter: makeReporter(), signal: ac.signal })

    expect(backupStore.clear).not.toHaveBeenCalled()
    expect(project.load).toHaveBeenCalledWith(localData.project, expect.anything())
    expect(editing.mode).toBe(EditingMode.AutoSave)
  })

  it('should prefer local backup when cloud and local revisions are equal', async () => {
    const cloudData = makeCloudSerialized('alice', 'my-project', 1)
    const localData = makeLocalSerialized('alice', 'my-project', 1)
    const backupStore = makeBackupStore(localData)

    const project = makeProject()
    const editing = makeEditing({ cloudData, project, backupStore })

    await editing.loadProject({ reporter: makeReporter(), signal: new AbortController().signal })

    // Equal revisions keep the local backup to preserve unsaved local work.
    expect(project.load).toHaveBeenCalledWith(localData.project, expect.anything())
  })

  it('should treat a restored local backup as unsaved', async () => {
    const cloudData = makeCloudSerialized('alice', 'my-project', 1)
    const localData = makeLocalSerialized('alice', 'my-project', 1)
    const backupStore = makeBackupStore(localData)
    const project = makeProject()
    const editing = makeEditing({ cloudData, project, backupStore })

    await editing.loadProject({ reporter: makeReporter(), signal: new AbortController().signal })
    editing.startEditing()
    await flushPromises()

    expect(editing.dirty).toBe(true)
    expect(editing.saving).toBe(false)
    expect(editing.savingError).toBeNull()
  })
})
