import { describe, expect, it, vi } from 'vitest'
import { ProjectExtraSettingsSource } from '@/apis/project'
import { GameProject } from '../game/project'
import { Sound } from '../game/sound'
import { GuidedLessonProject } from '../guided-lesson/project'
import { PlaygroundLessonProject } from '../playground-lesson/project'
import { fromText } from './file'
import { localHelpers } from './local'

vi.mock('localforage', () => ({
  default: {
    createInstance() {
      // Match IndexedDB's structured clone behavior at the storage boundary.
      const values = new Map<string, unknown>()
      return {
        async getItem(key: string) {
          return structuredClone(values.get(key) ?? null)
        },
        async setItem(key: string, value: unknown) {
          values.set(key, structuredClone(value))
        },
        async removeItem(key: string) {
          values.delete(key)
        }
      }
    }
  }
}))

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
    await localHelpers.save(key, { project: exported, record })
    const cached = await localHelpers.load(key)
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
