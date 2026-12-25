import 'fake-indexeddb/auto'
import { openDB } from 'idb'
import * as api from '@/apis/project'
import { CloudProject } from './storage'
import { mockProjectData } from './test'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ProjectExtraSettingsSource, ProjectType } from '@/apis/project'
import { GameProject } from '../../game/project'
import { Sound } from '../../game/sound'
import { GuidedLessonProject } from '../../guided-lesson/project'
import { PlaygroundLessonProject } from '../../playground-lesson/project'
import { fromText } from '../file'
import * as db from './indexed-db'

async function openStore() {
  return openDB('spx-gui', undefined, {
    upgrade(db) {
      db.createObjectStore('project')
    }
  })
}

afterEach(async () => {
  vi.restoreAllMocks()
  const db = await openStore()
  await db.clear('project')
  db.close()
})

it('reads a legacy entry without project type or revision and clears its files', async () => {
  const key = 'XBUILDER_CACHED_PROJECT'
  const store = await openStore()
  await store.put('project', { owner: 'alice', name: 'old', files: ['main.spx'] }, key)
  await store.put(
    'project',
    { name: 'main.spx', type: 'text/plain', lastModified: 1, content: new ArrayBuffer(3) },
    key + '/main.spx'
  )
  const entry = await db.loadFromIndexedDB(key)
  expect(entry?.record).toEqual({ owner: 'alice', name: 'old', revision: undefined })
  expect(entry?.project.metadata).toMatchObject({ type: ProjectType.Game, displayName: '', thumbnail: null })
  expect((await entry?.project.files['main.spx']?.arrayBuffer())?.byteLength).toBe(3)
  expect(entry?.backupId).toEqual(expect.any(String))
  await db.clearIndexedDB(key, entry!.backupId)
  expect(await store.count('project')).toBe(0)
  store.close()
})

describe.each([
  [
    'Game',
    () => {
      const project = new GameProject()
      project.addSound(new Sound('intro', fromText('intro.wav', 'Sample sound')))
      return project
    }
  ],
  [
    'Guided Course',
    () => {
      const project = new GuidedLessonProject()
      project.setPrompt('Guide the learner.')
      return project
    }
  ],
  [
    'Playground Course',
    () => {
      const project = new PlaygroundLessonProject()
      project.setLessonCode('onStart => {}')
      return project
    }
  ]
] as const)('%s local draft', (kind, createProject) => {
  it.each([
    ['with extra settings', { extraSettings: { source: ProjectExtraSettingsSource.Manual } }],
    ['without extra settings', {}]
  ] as const)('saves and restores the entire export %s', async (label, settings) => {
    const project = createProject()
    const cover = fromText('cover.png', 'Sample cover')
    project.setMetadata({ ...settings, displayName: 'Local draft', thumbnail: cover })
    const exported = await project.export()
    const key = `${kind}/${label}`

    const record = { owner: 'alice', name: 'project', revision: 3 }
    await db.saveToIndexedDB(key, { backupId: 'backup', project: exported, record })
    const cached = await db.loadFromIndexedDB(key)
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

it.each(['save', 'rename'] as const)('does not touch another tab’s newer backup on %s', async (action) => {
  const first = new CloudProject(mockProjectData())
  const second = new CloudProject(mockProjectData())
  const a = await first.getProject()
  const b = await second.getProject()
  a.metadata.displayName = 'A'
  b.metadata.displayName = 'B'
  const lifetime = new AbortController()
  try {
    for (const [cloudProject, project] of [
      [first, a],
      [second, b]
    ] as const) {
      cloudProject.startSaving({ signal: lifetime.signal, isOnline: () => false, onSaved: vi.fn() })
      cloudProject.scheduleSave(project)
      await cloudProject.saveLocalBackup(project, lifetime.signal)
    }
    const key = 'XBUILDER_CACHED_PROJECT'
    const before = await db.loadFromIndexedDB(key)
    expect(before?.project.metadata.displayName).toBe('B')
    vi.spyOn(api, 'updateProject').mockResolvedValue(
      mockProjectData({ name: action === 'rename' ? 'new' : 'project', revision: 2 })
    )
    const change = vi.spyOn(db, action === 'save' ? 'clearIndexedDB' : 'updateIndexedDBRecord')
    if (action === 'save') await first.flushSaving()
    else await first.rename('new')
    expect(change).toHaveBeenCalledOnce()
    await change.mock.results[0].value
    expect(await db.loadFromIndexedDB(key)).toEqual(before)
  } finally {
    lifetime.abort()
  }
})

it('only discards the backup that was shown to the user', async () => {
  const key = 'XBUILDER_CACHED_PROJECT'
  const cloudProject = new CloudProject(mockProjectData())
  const project = await cloudProject.getProject()
  const record = { owner: 'owner', name: 'other', revision: 1 }
  await db.saveToIndexedDB(key, { backupId: 'old', project, record })
  await cloudProject.loadForEditing(
    {
      confirmDiscardOtherBackup: async () => {
        await db.saveToIndexedDB(key, { backupId: 'new', project, record })
        return true
      },
      confirmDiscardStaleBackup: vi.fn(),
      openProject: vi.fn()
    },
    false,
    new AbortController().signal
  )
  expect((await db.loadFromIndexedDB(key))?.backupId).toBe('new')
})

it('updates the record while preserving files and clears only the matching version', async () => {
  const key = 'XBUILDER_CACHED_PROJECT'
  const project = await new CloudProject(mockProjectData()).getProject()
  project.files['main.spx'] = fromText('main.spx', 'code')
  await db.saveToIndexedDB(key, { backupId: 'one', project, record: { revision: 1 } })
  const store = await openStore()
  const raw = await store.get('project', key + '/main.spx')
  expect(raw).toBeDefined()
  await db.updateIndexedDBRecord(key, 'one', { revision: 2 })
  expect(await store.get('project', key + '/main.spx')).toEqual(raw)
  expect((await db.loadFromIndexedDB(key))?.record.revision).toBe(2)
  await db.clearIndexedDB(key, 'one')
  expect(await db.loadFromIndexedDB(key)).toBeNull()
  expect(await store.count('project')).toBe(0)
  store.close()
})

it('rolls back file replacement if the new metadata cannot be written', async () => {
  const key = 'XBUILDER_CACHED_PROJECT'
  const project = await new CloudProject(mockProjectData()).getProject()
  project.files['main.spx'] = fromText('main.spx', 'old')
  await db.saveToIndexedDB(key, { backupId: 'old', project, record: {} })
  project.files['main.spx'] = fromText('main.spx', 'new')
  Object.assign(project.metadata.extraSettings, { invalid: () => {} })
  await expect(db.saveToIndexedDB(key, { backupId: 'new', project, record: {} })).rejects.toMatchObject({
    name: 'DataCloneError'
  })
  const restored = await db.loadFromIndexedDB(key)
  expect(restored?.backupId).toBe('old')
  expect(await restored?.project.files['main.spx']?.arrayBuffer()).toEqual(
    await fromText('main.spx', 'old').arrayBuffer()
  )
})
