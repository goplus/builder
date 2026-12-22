import { describe, expect, it } from 'vitest'
import { fromText } from '@/models/common/file'
import { Backdrop } from '../backdrop'
import { Costume } from '../costume'
import { Sprite } from '../sprite'
import { Stage } from '../stage'
import { GenVersions } from './versions'

function makeImg(name: string) {
  return fromText(name, '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"/>')
}

function makeEdit(taskId: string) {
  return new GenVersions([{ taskId, instruction: 'Add a cape', comments: [] }], 0)
}

describe('image edit drafts', () => {
  it('persist with a costume only as unfinished generation state, and are not cloned', async () => {
    const sprite = Sprite.create('Hero', '')
    const costume = new Costume('idle', makeImg('idle.svg'))
    sprite.addCostume(costume)
    costume.setEdit(makeEdit('task-1'))

    const withoutGens = sprite.export({ sounds: [], includeGens: false })
    expect(Object.keys(withoutGens).some((k) => k.includes('/gens/'))).toBe(false)
    const loaded = await Sprite.load('Hero', sprite.export({ sounds: [], includeGens: true }), { sounds: [] })
    expect(loaded!.costumes[0].edit?.current?.taskId).toBe('task-1')
    expect(sprite.clone().costumes[0].edit).toBeNull()
  })

  it('persist with a backdrop only as unfinished generation state', async () => {
    const stage = new Stage('')
    const backdrop = new Backdrop('forest', makeImg('forest.svg'))
    stage.addBackdrop(backdrop)
    backdrop.setEdit(makeEdit('task-1'))

    const [, withoutGens] = stage.export({ includeGens: false })
    expect(Object.keys(withoutGens).some((k) => k.includes('backdrop-edits'))).toBe(false)
    const loaded = await Stage.load(...stage.export({ includeGens: true }))
    expect(loaded.backdrops[0].edit?.current?.taskId).toBe('task-1')
  })
})
