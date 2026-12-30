import { describe, expect, it } from 'vitest'
import { cloudHelpers } from '@/models/common/cloud'
import { asset2Sound } from '@/models/game/common/asset'
import { initialState, isPublic, libraryPage, review, samples, search, share, toAsset } from './model'

describe('asset library demo', () => {
  const crab = samples.find((s) => s.id === 'crab')!

  it('keeps a recommended sprite out of public search until a reviewer previews and lists it', () => {
    const state = initialState()
    expect(isPublic(state.crab.status)).toBe(false)
    state.crab.status = share(crab)
    expect(isPublic(state.crab.status)).toBe(true)
    expect(search(state, 'public', '')).not.toContain(crab)
    expect(search(state, 'public', '螃蟹')).toEqual([])
    state.crab.status = review(state.crab.status, 'list', false)
    expect(search(state, 'public', '小红蟹')).toEqual([])
    state.crab.status = review(state.crab.status, 'list', true)
    expect(search(state, 'public', '小红蟹')).toEqual([crab])
    expect(search(state, 'public', ' CRAB ')).toEqual([crab])
    expect(search(state, 'personal', '')).toEqual([])
  })

  it('preserves the original creator and personal reference after rejection or delisting', () => {
    const state = initialState()
    state.crab = { ...state.crab, status: share(crab), savedBy: ['guest'] }
    for (const decision of ['skip', 'list', 'delist'] as const) {
      state.crab.status = review(state.crab.status, decision, true)
      const personal = search(state, 'personal', '小红蟹')
      expect(personal).toEqual([crab])
      expect(toAsset(personal[0], crab.name.zh).owner).toBe('小禾')
      expect(search(state, 'public', '小红蟹')).toEqual(decision === 'list' ? [crab] : [])
    }
  })

  it('requires a separate listing decision after a safety review', () => {
    const pending = share(samples.find((s) => s.id === 'fish')!)
    expect(isPublic(pending)).toBe(false)
    expect(review(pending, 'list', true)).toBe('pending')
    expect(review(pending, 'allow', false)).toBe('pending')
    expect(review(pending, 'allow', true)).toBe('shared')
    expect(review(pending, 'return', true)).toBe('returned')
  })

  it.each(['footsteps', 'beach'])('keeps the shared %s reference available before listing', (id) => {
    const sample = samples.find((s) => s.id === id)!
    const state = initialState()
    expect(state[id].status).toBe('private')
    state[id] = { ...state[id], status: share(sample), savedBy: ['guest'] }
    expect(search(state, 'personal', sample.name.zh, sample.type)).toEqual([sample])
    expect(search(state, 'public', sample.name.en, sample.type)).toEqual([])
    state[id].status = review(state[id].status, 'list', true)
    expect(search(state, 'public', sample.name.en, sample.type)).toEqual([sample])
    expect(search(state, 'public', sample.name.zh)).toEqual([])
  })

  it('isolates original assets and references from other viewers', () => {
    const state = initialState()
    expect(search(state, 'personal', 'Crab', crab.type, samples, crab.owner)).toEqual([crab])
    state.crab = { ...state.crab, status: 'shared', savedBy: ['alice'] }
    expect(search(state, 'personal', 'Crab', crab.type, samples, undefined, 'alice')).toEqual([crab])
    expect(search(state, 'personal', 'Crab', crab.type, samples, undefined, 'bob')).toEqual([])
    expect(search(state, 'public', 'Crab')).toEqual([])
  })

  it('keeps all remote items when a local listing shifts the page boundary', async () => {
    const [local, ...remote] = samples.slice(0, 6).map((sample) => toAsset(sample, sample.name.en))
    const fetchPage = async (page: number) => ({ data: remote.slice((page - 1) * 3, page * 3), total: remote.length })
    const first = await libraryPage([local], 1, 3, fetchPage)
    const second = await libraryPage([local], 2, 3, fetchPage)
    expect(first.total).toBe(6)
    expect(first.data).toHaveLength(3)
    expect([...first.data, ...second.data]).toEqual([local, ...remote])
  })

  it('never publishes incomplete files', () => {
    const invalid = share(samples.find((s) => s.id === 'cloud')!)
    expect(invalid).toBe('invalid')
    expect(isPublic(invalid)).toBe(false)
    expect(review(invalid, 'list', true)).toBe('invalid')
  })

  it('loads the referenced clip through the project sound importer', async () => {
    cloudHelpers.setConfig({ baseUrl: 'https://assets.test', bucket: 'test' })
    const sample = samples.find((s) => s.id === 'footsteps')!
    const sound = await asset2Sound(toAsset(sample, sample.name.zh))
    expect(sound.name).toBe(sample.name.zh)
    expect(sound.assetMetadata?.owner).toBe(sample.owner)
  })
})
