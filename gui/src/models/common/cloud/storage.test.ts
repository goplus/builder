import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed } from 'vue'
import { initDayjs } from '@/setup/dayjs'
import * as api from '@/apis/project'
import * as releases from '@/apis/project-release'
import { Visibility } from '@/apis/project'
import { makeSignedInMock } from '@/stores/user/test'
import { CloudStorage } from '@/stores/cloud'
import { LocalBackup } from './local-backup'
import { CloudRecord } from './storage'
import { mockProjectRecordData, mockCloudRecord } from './test'

initDayjs()

afterEach(() => vi.restoreAllMocks())

const cloudStorage = new CloudStorage(makeSignedInMock('alice'))

describe('CloudRecord', () => {
  it('reads draft and published files from one open without refetching or replacing the draft', async () => {
    const data = mockProjectRecordData({
      visibility: Visibility.Public,
      files: { 'draft.txt': 'data:text/plain,draft' },
      latestRelease: {
        id: 'release',
        name: '1.0.0',
        projectFullName: 'owner/project',
        description: '',
        createdAt: '',
        updatedAt: '',
        remixCount: 0,
        files: { 'published.txt': 'data:text/plain,published' },
        thumbnail: 'https://example.com/release.png'
      }
    })
    const fetchProject = vi.spyOn(api, 'getProject').mockResolvedValue(data)
    const cloudRecord = await cloudStorage.open(data.owner, data.name)
    const published = await cloudRecord.read({ version: 'published' })
    const draft = await cloudRecord.read({ version: 'current' })
    expect(Object.keys((await cloudRecord.read()).files)).toEqual(['published.txt'])
    expect(Object.keys(published.files)).toEqual(['published.txt'])
    expect(published.metadata.thumbnail?.name).toBe('release.png')
    expect(Object.keys(draft.files)).toEqual(['draft.txt'])
    expect(draft.metadata).toEqual({
      type: data.type,
      displayName: data.displayName,
      description: data.description,
      instructions: data.instructions,
      extraSettings: data.extraSettings,
      thumbnail: null,
      aiDescription: '',
      aiDescriptionHash: ''
    })
    expect(cloudRecord.data).toEqual(data)
    expect(fetchProject).toHaveBeenCalledOnce()

    vi.spyOn(LocalBackup.prototype, 'load').mockResolvedValue(null)
    const backed = await cloudStorage.openWithLocalBackup(data.owner, data.name)
    const fallback = await backed.readWithLocalBackup(
      { onOtherProjectBackup: vi.fn(), onStaleBackup: vi.fn() },
      new AbortController().signal
    )
    expect(fallback.isBackup).toBe(false)
    expect(Object.keys(fallback.project.files)).toEqual(['published.txt'])
    expect(fetchProject).toHaveBeenCalledTimes(2)
  })

  it('falls back to the draft by default but rejects published-only reads without a release', async () => {
    const record = mockCloudRecord({ visibility: Visibility.Public, files: { 'draft.txt': 'data:text/plain,draft' } })
    await expect(record.read({ version: 'published' })).rejects.toThrow('The project is not published')
    const fallback = await record.read()
    expect(Object.keys(fallback.files)).toEqual(['draft.txt'])
  })

  it('restores a local backup before checking for a required public release', async () => {
    const record = mockCloudRecord()
    const { owner, name, revision } = record.data
    const project = await record.read()
    vi.spyOn(record.backup, 'load')
      .mockResolvedValueOnce({ project, record: { owner, name, revision } })
      .mockResolvedValue(null)
    const read = () =>
      record.readWithLocalBackup(
        { version: 'published', onOtherProjectBackup: vi.fn(), onStaleBackup: vi.fn() },
        new AbortController().signal
      )
    expect(await read()).toEqual({ project, isBackup: true })
    await expect(read()).rejects.toThrow('The project is not published')
  })

  it('loads an editor draft from the initial response and gives each open its own backup handle', async () => {
    const data = mockProjectRecordData()
    const fetchProject = vi.spyOn(api, 'getProject').mockResolvedValue(data)
    const load = vi.spyOn(LocalBackup.prototype, 'load').mockResolvedValue(null)
    const signal = new AbortController().signal
    for (const count of [1, 2]) {
      const cloudRecord = await cloudStorage.openWithLocalBackup(data.owner, data.name, signal)
      const draft = await cloudRecord.readWithLocalBackup(
        { onOtherProjectBackup: vi.fn(), onStaleBackup: vi.fn() },
        signal
      )
      expect(draft.isBackup).toBe(false)
      expect(draft.project.metadata.displayName).toBe(data.displayName)
      expect(fetchProject).toHaveBeenCalledTimes(count)
      expect(fetchProject).toHaveBeenLastCalledWith(data.owner, data.name, signal)
    }
    expect(load.mock.contexts[0]).not.toBe(load.mock.contexts[1])
  })

  it.each(['open', 'openWithLocalBackup'] as const)('rejects unsupported types in %s', async (open) => {
    const data = mockProjectRecordData({ type: 'unknown' as api.ProjectType })
    const fetchProject = vi.spyOn(api, 'getProject').mockResolvedValue(data)
    await expect(cloudStorage[open](data.owner, data.name)).rejects.toThrow(/unknown/)
    expect(fetchProject).toHaveBeenCalledOnce()
  })

  it('reads back a created project and subsequent writes without reopening it', async () => {
    const data = mockProjectRecordData()
    const fetchProject = vi.spyOn(api, 'getProject')
    const add = vi.spyOn(api, 'addProject').mockResolvedValueOnce(data)
    const update = vi.spyOn(api, 'updateProject').mockResolvedValueOnce({ ...data, displayName: 'Saved', revision: 2 })
    const project = await mockCloudRecord(data).read()
    const cloudRecord = await cloudStorage.create(project, data.name, data.visibility)
    expect(cloudRecord).toBeInstanceOf(CloudRecord)
    expect(add).toHaveBeenCalledOnce()
    expect(add.mock.calls[0][0]).toMatchObject({
      name: data.name,
      type: data.type,
      visibility: data.visibility,
      files: {},
      thumbnail: ''
    })
    expect(add.mock.calls[0][0]).not.toHaveProperty('owner')
    expect(add.mock.calls[0][0]).not.toHaveProperty('expectedRevision')
    expect(update).not.toHaveBeenCalled()
    const draft = await cloudRecord.read()
    expect(draft.metadata.displayName).toBe(data.displayName)
    draft.metadata.displayName = 'Saved'
    expect(cloudRecord.data.displayName).toBe(data.displayName)
    const backup = vi.spyOn(LocalBackup.prototype, 'save')
    await cloudRecord.write(draft)
    expect(backup).not.toHaveBeenCalled()
    expect(update).toHaveBeenCalledExactlyOnceWith(
      data.owner,
      data.name,
      expect.objectContaining({
        displayName: 'Saved',
        expectedRevision: data.revision,
        files: {},
        thumbnail: ''
      })
    )
    expect(update.mock.calls[0][2]).not.toHaveProperty('name')
    expect(update.mock.calls[0][2]).not.toHaveProperty('type')
    expect((await cloudRecord.read()).metadata.displayName).toBe('Saved')
    expect(fetchProject).not.toHaveBeenCalled()
  })

  it('queues rename and unpublish behind a draft write without advancing another open copy', async () => {
    const data = mockProjectRecordData({ visibility: Visibility.Public })
    vi.spyOn(api, 'getProject').mockResolvedValue(data)
    const cloudRecord = await cloudStorage.open(data.owner, data.name)
    const project = await cloudRecord.read()
    const other = await cloudStorage.open(data.owner, data.name)
    expect(other).not.toBe(cloudRecord)
    let finish!: (data: api.ProjectRecordData) => void
    const update = vi
      .spyOn(api, 'updateProject')
      .mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
      .mockResolvedValueOnce({ ...data, revision: 3, name: 'renamed' })
      .mockResolvedValueOnce({ ...data, revision: 4, name: 'renamed', visibility: Visibility.Private })

    const saving = cloudRecord.write(project)
    await vi.waitFor(() => expect(update).toHaveBeenCalledOnce())
    const rename = cloudRecord.rename('renamed')
    const unpublish = cloudRecord.unpublish()
    expect(update).toHaveBeenCalledOnce()
    finish({ ...data, revision: 2 })
    await Promise.all([saving, rename, unpublish])

    expect(update.mock.calls).toEqual([
      [data.owner, data.name, expect.objectContaining({ expectedRevision: 1, files: {} })],
      [data.owner, data.name, { name: 'renamed', expectedRevision: 2 }],
      [data.owner, 'renamed', { visibility: Visibility.Private, expectedRevision: 3 }]
    ])
    expect(cloudRecord.data).toMatchObject({ name: 'renamed', revision: 4, visibility: Visibility.Private })
    expect(other.data).toMatchObject({ name: data.name, revision: 1, visibility: Visibility.Public })
  })

  it('keeps the cached draft recoverable under the new name and revision', async () => {
    const data = mockProjectRecordData()
    const record = { owner: data.owner, name: 'renamed', revision: 2 }
    vi.spyOn(api, 'getProject')
      .mockResolvedValueOnce(data)
      .mockResolvedValueOnce({ ...data, ...record })
    const cloudRecord = await cloudStorage.openWithLocalBackup(data.owner, data.name)
    const project = await mockCloudRecord({ displayName: 'Unsaved' }).read()
    const save = vi.spyOn(LocalBackup.prototype, 'save').mockResolvedValue()
    const update = vi.spyOn(LocalBackup.prototype, 'updateRecord').mockResolvedValue()
    vi.spyOn(api, 'updateProject')
      .mockRejectedValueOnce(new Error('Offline'))
      .mockResolvedValueOnce({ ...data, ...record })
    await expect(cloudRecord.write(project)).rejects.toThrow('Offline')
    await cloudRecord.rename('renamed')
    expect(update).toHaveBeenCalledWith(record)
    expect(save).toHaveBeenCalledOnce()
    vi.spyOn(LocalBackup.prototype, 'load').mockResolvedValue({ ...save.mock.lastCall![0], record })
    const reopened = await cloudStorage.openWithLocalBackup(data.owner, 'renamed')
    expect(
      await reopened.readWithLocalBackup(
        { onOtherProjectBackup: vi.fn(), onStaleBackup: vi.fn() },
        new AbortController().signal
      )
    ).toEqual({ isBackup: true, project })
  })

  it('keeps a pending backup in sync through unpublish, making public and release creation', async () => {
    const data = mockProjectRecordData({ visibility: Visibility.Public, revision: 1 })
    vi.spyOn(api, 'getProject').mockResolvedValue(data)
    const cloudRecord = await cloudStorage.openWithLocalBackup(data.owner, data.name)
    vi.spyOn(LocalBackup.prototype, 'save').mockResolvedValue()
    const update = vi.spyOn(LocalBackup.prototype, 'updateRecord').mockResolvedValue()
    vi.spyOn(api, 'updateProject')
      .mockRejectedValueOnce(new Error('Offline'))
      .mockResolvedValueOnce({ ...data, visibility: Visibility.Private, revision: 2 })
      .mockResolvedValueOnce({ ...data, revision: 3 })
    const release = vi.spyOn(releases, 'createProjectRelease')
    vi.mocked(releases.createProjectRelease, { partial: true }).mockResolvedValue({ projectRevision: 4 })
    await expect(cloudRecord.write(await cloudRecord.read())).rejects.toThrow('Offline')
    await cloudRecord.unpublish()
    await cloudRecord.publish('New release')
    expect(release.mock.calls[0][2].expectedProjectRevision).toBe(3)
    expect(update.mock.calls.map(([record]) => record.revision)).toEqual([2, 3, 4])
  })

  it('does not wait for local writes or let their failure delay the cloud acknowledgement', async () => {
    const data = mockProjectRecordData()
    vi.spyOn(api, 'getProject').mockResolvedValue(data)
    const cloudRecord = await cloudStorage.openWithLocalBackup(data.owner, data.name)
    let fail!: (error: Error) => void
    const backup = vi
      .spyOn(LocalBackup.prototype, 'save')
      .mockReturnValueOnce(new Promise((_, reject) => (fail = reject)))
    const update = vi.spyOn(api, 'updateProject').mockResolvedValue({ ...data, revision: 2 })
    await cloudRecord.write(await cloudRecord.read())
    expect(backup).toHaveBeenCalledOnce()
    expect(update).toHaveBeenCalledOnce()
    expect(cloudRecord.data.revision).toBe(2)
    fail(new Error('Backup failed'))
  })

  it('warns only on revision changes and uses the refreshed revision for the next write', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const before = mockProjectRecordData({ revision: 1, releaseCount: 1, displayName: 'Original' })
    const after = mockProjectRecordData({
      revision: 2,
      releaseCount: 2,
      displayName: 'Other edit',
      likeCount: 12,
      files: { 'main.spx': 'data:text/plain,new' },
      visibility: Visibility.Public
    })
    vi.spyOn(api, 'getProject')
      .mockResolvedValueOnce(before)
      .mockResolvedValueOnce({ ...before, likeCount: 11 })
      .mockResolvedValueOnce(after)
    const cloudRecord = await cloudStorage.open(before.owner, before.name)
    const data = cloudRecord.data
    const revision = computed(() => data.revision)
    expect(revision.value).toBe(1)
    await cloudRecord.refresh()
    expect(data.likeCount).toBe(11)
    expect(warn).not.toHaveBeenCalled()
    await cloudRecord.refresh()
    expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('CloudRecord.refresh'), {
      expected: 1,
      actual: 2
    })
    expect(data).toEqual(after)
    expect(revision.value).toBe(2)
    const update = vi.spyOn(api, 'updateProject').mockResolvedValue({ ...after, name: 'renamed', revision: 3 })
    await cloudRecord.rename('renamed')
    expect(cloudRecord.data).toBe(data)
    expect(revision.value).toBe(3)
    expect(update).toHaveBeenCalledWith(before.owner, before.name, { name: 'renamed', expectedRevision: 2 })
  })

  it('does not adopt a replacement project at the same path', async () => {
    const before = mockProjectRecordData()
    vi.spyOn(api, 'getProject')
      .mockResolvedValueOnce(before)
      .mockResolvedValueOnce({ ...before, id: 'other' })
    const record = await cloudStorage.open(before.owner, before.name)
    await expect(record.refresh()).rejects.toThrow()
    expect(record.data).toEqual(before)
  })
})

describe('CloudRecord.publish', () => {
  it('queues unpublish until the release commits its revision', async () => {
    const record = mockCloudRecord({ visibility: Visibility.Public, revision: 1, releaseCount: 0 })
    vi.spyOn(releases, 'createProjectRelease')
    let finish!: () => void
    const pending = new Promise<void>((resolve) => {
      finish = resolve
    })
    vi.mocked(releases.createProjectRelease, { partial: true }).mockImplementation(async () => {
      await pending
      return { projectRevision: 2 }
    })
    const update = vi
      .spyOn(api, 'updateProject')
      .mockResolvedValue(mockProjectRecordData({ revision: 3, releaseCount: 1 }))
    const publishing = record.publish('First release')
    await vi.waitFor(() => expect(releases.createProjectRelease).toHaveBeenCalledOnce())
    const makingPrivate = record.unpublish()
    await Promise.resolve()
    expect(update).not.toHaveBeenCalled()
    expect(record.data.releaseCount).toBe(0)
    finish()
    await Promise.all([publishing, makingPrivate])
    expect(update.mock.lastCall?.[2]).toMatchObject({ expectedRevision: 2, visibility: Visibility.Private })
    expect(record.data).toMatchObject({ visibility: Visibility.Private, revision: 3, releaseCount: 1 })
  })

  it('reuses the public revision on retry after a failed first release', async () => {
    const record = mockCloudRecord({ revision: 7, releaseCount: 0 })
    const update = vi
      .spyOn(api, 'updateProject')
      .mockResolvedValue(mockProjectRecordData({ visibility: Visibility.Public, revision: 8, releaseCount: 0 }))
    const release = vi.spyOn(releases, 'createProjectRelease').mockRejectedValueOnce(new Error('service unavailable'))
    vi.mocked(releases.createProjectRelease, { partial: true }).mockResolvedValue({ projectRevision: 9 })
    await expect(record.publish('New instructions')).rejects.toThrow('The project is public')
    expect(record.data).toMatchObject({ visibility: Visibility.Public, revision: 8, releaseCount: 0 })
    await record.publish('Updated instructions after retry')
    expect(update).toHaveBeenCalledOnce()
    expect(release.mock.lastCall?.[2]).toMatchObject({
      expectedProjectRevision: 8,
      description: 'Updated instructions after retry'
    })
    expect(record.data).toMatchObject({ revision: 9, releaseCount: 1 })
  })
})
