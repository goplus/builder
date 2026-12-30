import { describe, expect, it } from 'vitest'
import { cloudHelpers } from '@/models/common/cloud'
import { asset2Sound, asset2Sprite } from '@/models/game/common/asset'
import {
  canUseLink,
  changeAudience,
  initialState,
  inReviewQueue,
  libraryPage,
  review,
  samples,
  search,
  share,
  toAsset
} from './model'

describe('asset library demo', () => {
  const crab = samples.find((s) => s.id === 'crab')!

  it('imports the separate animations, speeds and default costume used in the preview', async () => {
    cloudHelpers.setConfig({ baseUrl: 'https://assets.test', bucket: 'test' })
    const frames = crab.frames.map((_, i) => `https://assets.test/crab${i}.png`)
    const sprite = await asset2Sprite(toAsset({ ...crab, frames }, crab.name.zh))
    expect(sprite.costumes.map((c) => c.name)).toEqual(['默认'])
    expect(sprite.getDefaultAnimation()?.name).toBe('待机')
    expect(sprite.animations.map((a) => [a.name, a.costumes.length, a.duration])).toEqual([
      ['待机', 2, 1],
      ['横走', 6, 0.6],
      ['挥钳', 4, 0.8]
    ])
  })

  it('requires creator consent as well as a human preview and decision, even for an AI recommendation', () => {
    const state = initialState()
    expect(canUseLink(state.crab.status)).toBe(false)
    state.crab.status = share(crab)
    expect(canUseLink(state.crab.status)).toBe(true)
    expect(state.crab.audience).toBe('link')
    expect(inReviewQueue(state.crab)).toBe(false)
    expect(review(state.crab, 'list', true)).toBe('shared')
    expect(search(state, 'public', '')).not.toContain(crab)
    state.crab = { ...state.crab, ...changeAudience(state.crab, 'everyone') }
    expect(inReviewQueue(state.crab)).toBe(true)
    expect(search(state, 'public', '螃蟹')).toEqual([])
    state.crab.status = review(state.crab, 'list', false)
    expect(search(state, 'public', '小红蟹')).toEqual([])
    state.crab.status = review(state.crab, 'list', true)
    expect(search(state, 'public', '小红蟹')).toEqual([crab])
    expect(search(state, 'public', ' CRAB ')).toEqual([crab])
    expect(search(state, 'personal', '')).toEqual([])
  })

  it('withdraws a listing immediately, keeps references and requires fresh review if enabled again', () => {
    const state = initialState()
    state.shell.savedBy = ['guest']
    expect(search(state, 'public', 'Shell')).toHaveLength(1)
    state.shell = { ...state.shell, ...changeAudience(state.shell, 'link') }
    expect(inReviewQueue(state.shell)).toBe(false)
    expect(canUseLink(state.shell.status)).toBe(true)
    expect(search(state, 'personal', 'Shell')).toHaveLength(1)
    expect(search(state, 'public', 'Shell')).toEqual([])
    state.shell = { ...state.shell, ...changeAudience(state.shell, 'everyone') }
    expect(inReviewQueue(state.shell)).toBe(true)
    expect(search(state, 'public', 'Shell')).toEqual([])
  })

  it('preserves the original creator and personal reference after rejection or delisting', () => {
    const state = initialState()
    state.crab = { ...state.crab, status: share(crab), audience: 'everyone', savedBy: ['guest'] }
    for (const decision of ['skip', 'list', 'delist'] as const) {
      state.crab.status = review(state.crab, decision, true)
      const personal = search(state, 'personal', '小红蟹')
      expect(personal).toEqual([crab])
      expect(toAsset(personal[0], crab.name.zh).owner).toBe('小禾')
      expect(search(state, 'public', '小红蟹')).toEqual(decision === 'list' ? [crab] : [])
    }
  })

  it('requires a separate listing decision after a safety review', () => {
    const pending = initialState().fish
    pending.status = share(samples.find((s) => s.id === 'fish')!)
    expect(canUseLink(pending.status)).toBe(false)
    expect(inReviewQueue(pending)).toBe(true)
    expect(review(pending, 'list', true)).toBe('pending')
    expect(review(pending, 'allow', false)).toBe('pending')
    expect(review(pending, 'return', true)).toBe('returned')
    const allowed = { ...pending, status: review(pending, 'allow', true) }
    expect(allowed.status).toBe('shared')
    expect(inReviewQueue(allowed)).toBe(false)
    expect(review(allowed, 'list', true)).toBe('shared')
    const publicRequest = { ...pending, ...changeAudience(pending, 'everyone') }
    expect(review(publicRequest, 'list', true)).toBe('pending')
    expect(review(publicRequest, 'allow', true)).toBe('shared')
  })

  it.each(['footsteps', 'beach'])('keeps the shared %s reference available before listing', (id) => {
    const sample = samples.find((s) => s.id === id)!
    const state = initialState()
    expect(state[id].status).toBe('private')
    state[id] = { ...state[id], status: share(sample), audience: 'everyone', savedBy: ['guest'] }
    expect(search(state, 'personal', sample.name.zh, sample.type)).toEqual([sample])
    expect(search(state, 'public', sample.name.en, sample.type)).toEqual([])
    state[id].status = review(state[id], 'list', true)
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
    const invalid = initialState().cloud
    invalid.status = share(samples.find((s) => s.id === 'cloud')!)
    expect(invalid.status).toBe('invalid')
    expect(canUseLink(invalid.status)).toBe(false)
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
