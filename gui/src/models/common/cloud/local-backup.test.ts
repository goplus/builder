import 'fake-indexeddb/auto'
import { openDB } from 'idb'
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import * as api from '@/apis/project'
import { ProjectExtraSettingsSource } from '@/apis/project'
import { FS } from '../fs'
import { GameProject } from '../../game/project'
import { Sound } from '../../game/sound'
import { GuidedLessonProject } from '../../guided-lesson/project'
import { PlaygroundLessonProject } from '../../playground-lesson/project'
import { fromText, toText } from '../file'
import { fromPortableLayout, toPortableLayout } from '../portable-layout'
import { defaultProjectMetadata } from '../../project'
import { mockCloudRecord, mockProjectRecordData, TestCloudRecord } from './test'
import { LocalBackup } from './local-backup'

let localBackup: LocalBackup
beforeEach(() => {
  localBackup = new LocalBackup()
})
const key = 'XBUILDER_CACHED_PROJECT'

async function openStore() {
  return openDB('spx-gui', undefined, {
    upgrade(db) {
      db.createObjectStore('project')
    }
  })
}

afterEach(async () => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  const db = await openStore()
  await db.clear('project')
  db.close()
})

it('reads a legacy entry without project type or revision and clears its files', async () => {
  const store = await openStore()
  await store.put(
    'project',
    {
      owner: 'alice',
      name: 'old',
      files: ['main.spx'],
      aiDescription: null,
      aiDescriptionHash: null,
      extraSettings: undefined,
      visibility: 1
    },
    key
  )
  await store.put(
    'project',
    { name: 'main.spx', type: 'text/plain', lastModified: 1, content: new ArrayBuffer(3) },
    key + '/main.spx'
  )
  const entry = await localBackup.load()
  expect(entry?.record).toEqual({ owner: 'alice', name: 'old', revision: undefined })
  expect(entry?.project.metadata).toEqual(defaultProjectMetadata)
  expect((await entry?.project.files['main.spx']?.arrayBuffer())?.byteLength).toBe(3)
  expect((await store.get('project', key)).backupId).toEqual(expect.any(String))
  await localBackup.clear()
  expect(await store.count('project')).toBe(0)
  store.close()
})

describe.each([
  [
    'Game',
    () => {
      const project = new GameProject(new FS())
      project.addSound(new Sound(new FS(), 'intro', fromText('intro.wav', 'Sample sound')))
      return project
    }
  ],
  [
    'Guided Course',
    () => {
      const project = new GuidedLessonProject(new FS())
      project.setPrompt('Guide the learner.')
      return project
    }
  ],
  [
    'Playground Course',
    () => {
      const project = new PlaygroundLessonProject(new FS())
      project.setLessonCode('onStart => {}')
      return project
    }
  ]
] as const)('%s local draft', (_kind, createProject) => {
  it.each([
    ['with extra settings', { extraSettings: { source: ProjectExtraSettingsSource.Manual } }],
    ['without extra settings', {}]
  ] as const)('saves and restores the entire export %s', async (_label, settings) => {
    const project = createProject()
    const cover = fromText('cover.png', 'Sample cover')
    if ('extraSettings' in settings) project.setExtraSettings(settings.extraSettings)
    project.setDisplayName('Local draft')
    project.setThumbnail(cover)
    const exported = await project.export()

    const record = { owner: 'alice', name: 'project', revision: 3 }
    await localBackup.save({ project: exported, record })
    const cached = await localBackup.load()
    expect(cached?.record).toEqual(record)
    const restored = cached?.project
    if (restored == null) throw new Error('Expected the saved local draft')

    const { thumbnail, ...restoredMetadata } = restored.metadata
    const { thumbnail: _, ...exportedMetadata } = exported.metadata
    expect(restoredMetadata).toEqual(exportedMetadata)
    expect(restoredMetadata).toMatchObject({ ...settings, type: project.type, displayName: 'Local draft' })
    expect(await thumbnail?.arrayBuffer()).toEqual(await cover.arrayBuffer())

    expect(Object.keys(restored.files)).toEqual(Object.keys(exported.files))
    for (const path of Object.keys(exported.files)) {
      expect(await restored.files[path]?.arrayBuffer()).toEqual(await exported.files[path]?.arrayBuffer())
    }
  })
})

it.each(['write', 'rename'] as const)('does not touch another tab’s newer backup on %s', async (action) => {
  const first = new TestCloudRecord()
  const localBackup = first.backup
  const a = await first.read()
  const b = await first.read()
  b.metadata.displayName = 'B'
  await localBackup.save({ project: a, record: { revision: 1 } })
  const other = new LocalBackup()
  const entry = { project: b, record: { revision: 1 } }
  const change = vi.spyOn(localBackup, action === 'write' ? 'clear' : 'updateRecord')
  let finish!: (data: api.ProjectRecordData) => void
  vi.spyOn(api, 'updateProject').mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
  const write = action === 'write' ? first.write(a) : first.rename('new')
  // Queue a read behind A's local write before B replaces it.
  await localBackup.load()
  await other.save(entry)
  finish(mockProjectRecordData({ revision: 2, name: 'new' }))
  await write
  expect(change).toHaveBeenCalledOnce()
  await change.mock.results[0].value
  expect(await other.load()).toMatchObject(entry)
})

it('only discards the backup that was shown to the user', async () => {
  const cloudRecord = new TestCloudRecord()
  const project = await cloudRecord.read()
  const record = { owner: 'owner', name: 'other', revision: 1 }
  await localBackup.save({ project, record })
  await cloudRecord.readWithLocalBackup(
    {
      onOtherProjectBackup: async () => {
        await localBackup.save({ project, record: { ...record, revision: 2 } })
        return 'discard'
      },
      onStaleBackup: vi.fn()
    },
    new AbortController().signal
  )
  expect((await localBackup.load())?.record.revision).toBe(2)
})

it('updates the record while preserving files and clears only the matching version', async () => {
  const project = await mockCloudRecord().read()
  project.files['main.spx'] = fromText('main.spx', 'code')
  await localBackup.save({ project, record: { revision: 1 } })
  const store = await openStore()
  const raw = await store.get('project', key + '/main.spx')
  expect(raw).toBeDefined()
  await localBackup.updateRecord({ revision: 2 })
  expect(await store.get('project', key + '/main.spx')).toEqual(raw)
  expect((await localBackup.load())?.record.revision).toBe(2)
  await localBackup.clear()
  expect(await localBackup.load()).toBeNull()
  expect(await store.count('project')).toBe(0)
  store.close()
})

it('rolls back file replacement if the new metadata cannot be written', async () => {
  const project = await mockCloudRecord().read()
  project.files['main.spx'] = fromText('main.spx', 'old')
  await localBackup.save({ project, record: { revision: 1 } })
  project.files['main.spx'] = fromText('main.spx', 'new')
  project.metadata.extraSettings = Object.assign({}, project.metadata.extraSettings, { invalid: () => {} })
  await expect(localBackup.save({ project, record: {} })).rejects.toMatchObject({
    name: 'DataCloneError'
  })
  await localBackup.updateRecord({ revision: 2 })
  const restored = await new LocalBackup().load()
  expect(restored?.record.revision).toBe(1)
  expect(await restored?.project.files['main.spx']?.arrayBuffer()).toEqual(
    await fromText('main.spx', 'old').arrayBuffer()
  )
  await localBackup.clear()
  expect(await localBackup.load()).toBeNull()
})

it('keeps A on its old revision if B fails to back up before A commits, then clears A after B commits', async () => {
  const cloud = new TestCloudRecord({ revision: 5 })
  const a = await cloud.read()
  const b = await cloud.read()
  a.metadata.displayName = 'A'
  b.metadata.displayName = 'B'
  const save = vi.spyOn(cloud.backup, 'save')
  let finishA!: (data: api.ProjectRecordData) => void
  let finishB!: (data: api.ProjectRecordData) => void
  const update = vi
    .spyOn(api, 'updateProject')
    .mockReturnValueOnce(new Promise((resolve) => (finishA = resolve)))
    .mockReturnValueOnce(new Promise((resolve) => (finishB = resolve)))
  const savingA = cloud.write(a)
  await save.mock.results[0].value
  const fail = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => {
    throw new Error('Backup failed')
  })
  const savingB = cloud.write(b)
  await expect(save.mock.results[1].value).rejects.toThrow('Backup failed')
  fail.mockRestore()
  finishA(mockProjectRecordData({ revision: 6 }))
  await savingA
  await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(2))
  expect(cloud.data.revision).toBe(6)
  const observer = new LocalBackup()
  expect(await observer.load()).toMatchObject({ record: { revision: 5 }, project: { metadata: { displayName: 'A' } } })
  expect(update.mock.lastCall?.[2].expectedRevision).toBe(6)
  finishB(mockProjectRecordData({ revision: 7 }))
  await savingB
  await vi.waitFor(async () => expect(await observer.load()).toBeNull())
})

it('queues record updates behind file preparation', async () => {
  const project = await mockCloudRecord().read()
  const writing = localBackup.save({ project, record: { revision: 1 } })
  const advancing = localBackup.updateRecord({ revision: 2 })
  await Promise.all([writing, advancing])
  expect((await new LocalBackup().load())?.record.revision).toBe(2)
})

it('keeps a portable config, its unknown fields and a nonstandard cover extension on recovery', async () => {
  const text = '{ "type":"game", "private":42 }\r\n'
  const input = {
    'builder-meta.json': fromText('builder-meta.json', text),
    'builder-thumbnail.jpeg': fromText('cover.jpeg', 'test'),
    'builder-ai-description.md': fromText('description.md', '')
  }
  await localBackup.save({ project: await fromPortableLayout(input), record: { owner: 'alice' } })
  const recovered = await new LocalBackup().load()
  const files = toPortableLayout(recovered!.project)
  expect(Object.keys(files).sort()).toEqual(Object.keys(input).sort())
  expect(await toText(files['builder-meta.json']!)).toBe(text)
  expect(await toText(files['builder-thumbnail.jpeg']!)).toBe('test')
})
