import { afterEach, describe, expect, it, vi } from 'vitest'
import * as api from '@/apis/project'
import { Visibility } from '@/apis/project'
import * as db from './indexed-db'
import { cloudStorage, CloudProject } from './storage'
import { mockProjectData, mockCloudProject } from './test'

afterEach(() => vi.restoreAllMocks())

describe('CloudStorage', () => {
  it('reads draft and published files from one open without refetching or replacing the draft', async () => {
    const data = mockProjectData({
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
    const cloudProject = await cloudStorage.open(data.owner, data.name)
    const published = await cloudProject.getProject({ preferPublished: true })
    const draft = await cloudProject.getProject()
    expect(Object.keys(published.files)).toEqual(['published.txt'])
    expect(published.metadata.thumbnail?.name).toBe('release.png')
    expect(Object.keys(draft.files)).toEqual(['draft.txt'])
    expect(draft.metadata.thumbnail).toBeNull()
    expect(cloudProject.projectData).toEqual(data)
    expect(fetchProject).toHaveBeenCalledOnce()
  })

  it('reads back a created project and subsequent writes without reopening it', async () => {
    const data = mockProjectData()
    const fetchProject = vi.spyOn(api, 'getProject')
    const add = vi.spyOn(api, 'addProject').mockResolvedValueOnce(data)
    const update = vi.spyOn(api, 'updateProject').mockResolvedValueOnce({ ...data, displayName: 'Saved', revision: 2 })
    const project = await mockCloudProject(data).getProject()
    const cloudProject = await cloudStorage.create(project, data)
    expect(cloudProject).toBeInstanceOf(CloudProject)
    expect(add).toHaveBeenCalledOnce()
    expect(add.mock.calls[0][0]).toMatchObject({
      name: data.name,
      type: data.type,
      visibility: data.visibility,
      files: {},
      thumbnail: ''
    })
    expect(add.mock.calls[0][0]).not.toHaveProperty('expectedRevision')
    expect(update).not.toHaveBeenCalled()
    const draft = await cloudProject.getProject()
    expect(draft.metadata.displayName).toBe(data.displayName)
    draft.metadata.displayName = 'Saved'
    expect(cloudProject.projectData.displayName).toBe(data.displayName)
    await cloudProject.save(draft)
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
    expect((await cloudProject.getProject()).metadata.displayName).toBe('Saved')
    expect(fetchProject).not.toHaveBeenCalled()
  })

  it('queues rename and unpublish behind a draft write without advancing another open copy', async () => {
    const data = mockProjectData({ visibility: Visibility.Public })
    vi.spyOn(api, 'getProject').mockResolvedValue(data)
    const cloudProject = await cloudStorage.open(data.owner, data.name)
    const project = await cloudProject.getProject()
    const other = await cloudStorage.open(data.owner, data.name)
    expect(other).not.toBe(cloudProject)
    let finish!: (data: api.ProjectData) => void
    const update = vi
      .spyOn(api, 'updateProject')
      .mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
      .mockResolvedValueOnce({ ...data, revision: 3, name: 'renamed' })
      .mockResolvedValueOnce({ ...data, revision: 4, name: 'renamed', visibility: Visibility.Private })

    const saving = cloudProject.save(project)
    await vi.waitFor(() => expect(update).toHaveBeenCalledOnce())
    const rename = cloudProject.rename('renamed')
    const unpublish = cloudProject.unpublish()
    expect(update).toHaveBeenCalledOnce()
    finish({ ...data, revision: 2 })
    await Promise.all([saving, rename, unpublish])

    expect(update.mock.calls).toEqual([
      [data.owner, data.name, expect.objectContaining({ expectedRevision: 1, files: {} })],
      [data.owner, data.name, { name: 'renamed', expectedRevision: 2 }],
      [data.owner, 'renamed', { visibility: Visibility.Private, expectedRevision: 3 }]
    ])
    expect(cloudProject.projectData).toMatchObject({ name: 'renamed', revision: 4, visibility: Visibility.Private })
    expect(other.projectData).toMatchObject({ name: data.name, revision: 1, visibility: Visibility.Public })
  })

  it('keeps the cached draft recoverable under the new name and revision', async () => {
    const save = vi.spyOn(db, 'saveToIndexedDB').mockResolvedValue()
    const cloudProject = new CloudProject(mockProjectData())
    const project = await mockCloudProject({ displayName: 'Unsaved' }).getProject()
    const signal = new AbortController().signal
    const update = vi.spyOn(db, 'updateIndexedDBRecord').mockResolvedValue()
    await cloudProject.saveLocalBackup(project, signal)
    vi.spyOn(api, 'updateProject').mockResolvedValue(mockProjectData({ name: 'renamed', revision: 2 }))
    await cloudProject.rename('renamed')
    const entry = save.mock.lastCall![1]
    const record = { owner: cloudProject.projectData.owner, name: 'renamed', revision: 2 }
    expect(update).toHaveBeenCalledWith('XBUILDER_CACHED_PROJECT', entry.backupId, record)
    expect(save).toHaveBeenCalledOnce()
    vi.spyOn(db, 'loadFromIndexedDB').mockResolvedValue({ ...entry, record })
    const reopened = new CloudProject(mockProjectData({ name: 'renamed', revision: 2 }))
    expect(await reopened.loadLocalBackup(signal)).toEqual({ kind: 'draft', stale: false, project })
  })

  it('refreshes likes without silently adopting another writer’s revision', async () => {
    const cloudProject = mockCloudProject()
    vi.spyOn(api, 'getProject').mockResolvedValue(mockProjectData({ likeCount: 12, revision: 2 }))
    await cloudProject.refreshLikeCount()
    expect(cloudProject.projectData.likeCount).toBe(12)
    expect(cloudProject.projectData.revision).toBe(1)
  })
})
