import { describe, expect, it } from 'vitest'
import { fromConfig, fromText } from '@/models/common/file'
import { Backdrop } from '../backdrop'
import { Costume } from '../costume'
import { Sprite } from '../sprite'
import { Stage } from '../stage'
import { backdropEditsConfigPath } from './image-edit'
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

  it.each([{}, { edits: null }, { edits: {} }])(
    'loads the stage despite invalid edit metadata %j',
    async (metadata) => {
      const stage = new Stage('')
      stage.addBackdrop(new Backdrop('forest', makeImg('forest.svg')))
      const [config, files] = stage.export()
      files[backdropEditsConfigPath] = fromConfig('index.json', metadata)
      const loaded = await Stage.load(config, files)
      expect(loaded.backdrops[0].name).toBe('forest')
      expect(loaded.backdrops[0].edit).toBeNull()
    }
  )

  it('skips damaged drafts and keeps valid versions when loading a stage', async () => {
    const stage = new Stage('')
    const forest = new Backdrop('forest', makeImg('forest.svg'))
    const sky = new Backdrop('sky', makeImg('sky.svg'))
    stage.addBackdrop(forest)
    stage.addBackdrop(sky)
    const [config, files] = stage.export()
    files[backdropEditsConfigPath] = fromConfig('index.json', {
      edits: [
        { targetId: forest.id, items: [null] },
        {
          targetId: sky.id,
          items: [...makeEdit('task-1').items, { taskId: 'task-2', instruction: '', comments: [null] }]
        }
      ]
    })
    const loaded = await Stage.load(config, files)
    expect(loaded.backdrops[0].edit).toBeNull()
    expect(loaded.backdrops[1].edit?.current?.taskId).toBe('task-1')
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
