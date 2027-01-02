import { describe, expect, it } from 'vitest'
import { FS } from '../common/fs'
import { Sprite, State } from './sprite'
import { Animation } from './animation'
import { Costume } from './costume'
import { File, fromConfig } from '../common/file'

function makeCostume(name: string) {
  return new Costume(new FS(), name, new File(`${name}.png`, async () => new ArrayBuffer(0)))
}

describe('Sprite', () => {
  it.each([false, true])(
    'should preserve loaded names and bindings when cloning (preserveId=%s)',
    async (preserveId) => {
      const longName = 'a'.repeat(101)
      const files = {
        'assets/sprites/MySprite/index.json': fromConfig('index.json', {
          costumes: [
            { name: '', path: 'blank.png' },
            { name: longName, path: 'long.png' },
            { name: '__animation__', path: 'frame.png' }
          ],
          fAnimations: { '': { frameFrom: '__animation__', frameTo: '__animation__' } },
          defaultAnimation: '',
          animBindings: { die: '' }
        }),
        'assets/sprites/MySprite/blank.png': makeCostume('').img,
        'assets/sprites/MySprite/long.png': makeCostume(longName).img,
        'assets/sprites/MySprite/frame.png': makeCostume('frame').img
      }
      const sprite = await Sprite.load('MySprite', files, { sounds: [] })
      if (sprite == null) throw new Error('sprite expected')
      const clone = sprite.clone(preserveId)
      expect(clone.costumes.map((c) => c.name)).toEqual(['', longName])
      expect(clone.costumes.every((c) => c.parent === clone)).toBe(true)
      expect(clone.costumes[0]).not.toBe(sprite.costumes[0])
      expect(clone.animations[0].name).toBe('')
      expect(clone.animations[0].sprite).toBe(clone)
      expect(clone.animations[0].costumes[0].name).toBe('')
      expect(clone.animations[0].costumes[0].parent).toBe(clone)
      expect(clone.getAnimationBoundStates(clone.animations[0].id)).toEqual([State.Default, State.Die])
      if (preserveId) expect(clone.id).toBe(sprite.id)
      else expect(clone.id).not.toBe(sprite.id)
    }
  )

  it('should export & load animations correctly', async () => {
    const fs = new FS()
    const sprite = new Sprite(fs, 'MySprite')
    sprite.addCostume(makeCostume('costume1'))
    sprite.addCostume(makeCostume('costume2'))
    const animation1 = new Animation('animation1')
    animation1.setCostumes([makeCostume('costume3'), makeCostume('costume4')])
    const animation2 = new Animation('animation2')
    animation2.setCostumes([makeCostume('costume5'), makeCostume('costume6')])
    sprite.addAnimation(animation1)
    sprite.addAnimation(animation2)
    const exported = fs.toFiles()
    const [loadedSprite] = await Sprite.loadAll(exported, { sounds: [] })
    expect(loadedSprite.costumes.map((c) => c.name)).toEqual(['costume1', 'costume2'])
    expect(loadedSprite.animations.map((c) => c.name)).toEqual(['animation1', 'animation2'])
    expect(loadedSprite.animations[0].costumes.map((c) => c.name)).toEqual(['costume3', 'costume4'])
    expect(loadedSprite.animations[1].costumes.map((c) => c.name)).toEqual(['costume5', 'costume6'])
  })
  it('should handle id-name conversion for animationBindings correctly', async () => {
    const fs = new FS()
    const sprite = new Sprite(fs, 'MySprite')
    const animation = new Animation('animation')
    animation.setCostumes([makeCostume('costume1')])
    sprite.addAnimation(animation)
    sprite.setAnimationBoundStates(animation.id, [State.Turn, State.Die])
    expect(sprite.getAnimationBoundStates(animation.id)).toEqual([State.Die, State.Turn])

    const exported = fs.toFiles()
    const imported = await Sprite.loadAll(exported, { sounds: [] })

    expect(imported[0].getAnimationBoundStates(animation.id)).toEqual([State.Die, State.Turn])
  })
  it('should move costumes correctly', async () => {
    const sprite = new Sprite(new FS(), 'MySprite')
    const costume1 = makeCostume('costume1')
    const costume2 = makeCostume('costume2')
    const costume3 = makeCostume('costume3')
    sprite.addCostume(costume1)
    sprite.addCostume(costume2)
    sprite.addCostume(costume3)
    expect(sprite.defaultCostume?.name).toEqual('costume1')
    sprite.moveCostume(0, 1)
    expect(sprite.costumes.map((c) => c.name)).toEqual(['costume2', 'costume1', 'costume3'])
    expect(sprite.defaultCostume?.name).toEqual('costume1')
    expect(costume1.parent).toEqual(sprite)

    sprite.moveCostume(1, 2)
    expect(sprite.costumes.map((c) => c.name)).toEqual(['costume2', 'costume3', 'costume1'])
    expect(sprite.defaultCostume?.name).toEqual('costume1')

    sprite.moveCostume(2, 0)
    expect(sprite.costumes.map((c) => c.name)).toEqual(['costume1', 'costume2', 'costume3'])
    expect(sprite.defaultCostume?.name).toEqual('costume1')

    sprite.moveCostume(2, 1)
    expect(sprite.costumes.map((c) => c.name)).toEqual(['costume1', 'costume3', 'costume2'])
    expect(sprite.defaultCostume?.name).toEqual('costume1')

    sprite.moveCostume(1, 1)
    expect(sprite.costumes.map((c) => c.name)).toEqual(['costume1', 'costume3', 'costume2'])
    expect(sprite.defaultCostume?.name).toEqual('costume1')

    // invalid index causes error:
    expect(() => sprite.moveCostume(2, 3)).toThrow()
    expect(() => sprite.moveCostume(-1, 1)).toThrow()
  })
  it('should move animations correctly', async () => {
    const sprite = new Sprite(new FS(), 'MySprite')
    const animation1 = new Animation('animation1')
    const animation2 = new Animation('animation2')
    const animation3 = new Animation('animation3')
    sprite.addAnimation(animation1)
    sprite.addAnimation(animation2)
    sprite.addAnimation(animation3)
    sprite.setAnimationBoundStates(animation1.id, [State.Default])
    sprite.setAnimationBoundStates(animation2.id, [State.Step])
    sprite.setAnimationBoundStates(animation3.id, [State.Die])

    expect(sprite.animations.map((a) => a.name)).toEqual(['animation1', 'animation2', 'animation3'])
    sprite.moveAnimation(0, 1)
    expect(sprite.animations.map((a) => a.name)).toEqual(['animation2', 'animation1', 'animation3'])
    expect(sprite.getAnimationBoundStates(animation1.id)).toEqual([State.Default])
    expect(sprite.getAnimationBoundStates(animation2.id)).toEqual([State.Step])
    expect(sprite.getAnimationBoundStates(animation3.id)).toEqual([State.Die])
    sprite.moveAnimation(2, 0)
    expect(sprite.animations.map((a) => a.name)).toEqual(['animation3', 'animation2', 'animation1'])
    expect(sprite.getAnimationBoundStates(animation1.id)).toEqual([State.Default])
    expect(sprite.getAnimationBoundStates(animation2.id)).toEqual([State.Step])
    expect(sprite.getAnimationBoundStates(animation3.id)).toEqual([State.Die])
  })
  it('should setAnimationBoundStates correctly with overwrite', () => {
    const sprite = new Sprite(new FS(), 'MySprite')
    const animation1 = new Animation('animation1')
    const animation2 = new Animation('animation2')
    const animation3 = new Animation('animation3')
    sprite.addAnimation(animation1)
    sprite.addAnimation(animation2)
    sprite.addAnimation(animation3)
    sprite.setAnimationBoundStates(animation1.id, [State.Default, State.Step], true)
    sprite.setAnimationBoundStates(animation2.id, [State.Default, State.Die], true)
    expect(sprite.getAnimationBoundStates(animation1.id)).toEqual([State.Step])
    expect(sprite.getAnimationBoundStates(animation2.id)).toEqual([State.Default, State.Die])

    sprite.setAnimationBoundStates(animation3.id, [State.Die, State.Step])
    expect(sprite.getAnimationBoundStates(animation1.id)).toEqual([])
    expect(sprite.getAnimationBoundStates(animation2.id)).toEqual([State.Default])
    expect(sprite.getAnimationBoundStates(animation3.id)).toEqual([State.Die, State.Step])

    sprite.setAnimationBoundStates(animation3.id, [State.Die])
    expect(sprite.getAnimationBoundStates(animation1.id)).toEqual([])
    expect(sprite.getAnimationBoundStates(animation2.id)).toEqual([State.Default])
    expect(sprite.getAnimationBoundStates(animation3.id)).toEqual([State.Die])

    sprite.setAnimationBoundStates(animation1.id, [State.Default, State.Step], false)
    expect(sprite.getAnimationBoundStates(animation1.id)).toEqual([State.Step])
    expect(sprite.getAnimationBoundStates(animation2.id)).toEqual([State.Default])
    expect(sprite.getAnimationBoundStates(animation3.id)).toEqual([State.Die])
  })

  it('should clone correctly', () => {
    const sprite = new Sprite(new FS(), 'MySprite')

    sprite.addCostume(makeCostume('costume1'))
    sprite.addCostume(makeCostume('costume2'))

    const animation1 = new Animation('animation1')
    animation1.setCostumes([makeCostume('costume3'), makeCostume('costume4')])
    sprite.addAnimation(animation1)

    const animation2 = new Animation('animation2')
    animation2.setCostumes([makeCostume('costume5'), makeCostume('costume6')])
    sprite.addAnimation(animation2)

    const clone = sprite.clone()
    expect(clone.id).not.toEqual(sprite.id)
    expect(clone.name).toEqual(sprite.name)

    expect(clone.costumes.length).toEqual(sprite.costumes.length)
    expect(clone.costumes.map(({ name }) => name)).toEqual(['costume1', 'costume2'])
    expect(clone.costumes[0].id).not.toEqual(sprite.costumes[0].id)
    expect(clone.costumes[1].id).not.toEqual(sprite.costumes[1].id)

    expect(clone.animations.length).toEqual(sprite.animations.length)

    expect(clone.animations[0].name).toEqual(sprite.animations[0].name)
    expect(clone.animations[0].costumes.length).toEqual(sprite.animations[0].costumes.length)
    expect(clone.animations[0].costumes.map(({ name }) => name)).toEqual(['costume3', 'costume4'])

    expect(clone.animations[1].name).toEqual(sprite.animations[1].name)
    expect(clone.animations[1].costumes.length).toEqual(sprite.animations[1].costumes.length)
    expect(clone.animations[1].costumes.map(({ name }) => name)).toEqual(['costume5', 'costume6'])
  })

  it('should clone correctly by preserveId', () => {
    const sprite = new Sprite(new FS(), 'MySprite')
    sprite.addCostume(makeCostume('costume1'))
    const animation1 = new Animation('animation1')
    sprite.addAnimation(animation1)

    const clone = sprite.clone(true)
    expect(clone.id).toEqual(sprite.id)
    expect(clone.costumes[0].id).toEqual(sprite.costumes[0].id)
    expect(clone.animations[0].id).toEqual(sprite.animations[0].id)
  })

  it('should clone getAnimationBoundStates correctly', () => {
    const sprite = new Sprite(new FS(), 'MySprite')
    const animation1 = new Animation('animation1')
    const animation2 = new Animation('animation2')
    sprite.addAnimation(animation1)
    sprite.addAnimation(animation2)

    sprite.setAnimationBoundStates(animation1.id, [State.Default, State.Step])
    sprite.setAnimationBoundStates(animation2.id, [State.Die])

    const clone = sprite.clone()

    expect(clone.getDefaultAnimation()?.name).toEqual(animation1.name)
    expect(clone.getAnimationBoundStates(clone.animations[0].id)).toEqual([State.Default, State.Step])
    expect(clone.getAnimationBoundStates(clone.animations[1].id)).toEqual([State.Die])
  })

  it('should add costume after correctly', () => {
    const sprite = new Sprite(new FS(), 'sprite1')
    const costume1 = makeCostume('default')
    const costume2 = makeCostume('costume2')
    const costume3 = makeCostume('costume3')
    const costume4 = makeCostume('costume4')
    sprite.addCostume(costume1)
    sprite.addCostumeAfter(costume4, costume1.id)
    sprite.addCostumeAfter(costume3, costume4.id)
    sprite.addCostumeAfter(costume2, costume3.id)
    expect(sprite.costumes.map(({ name }) => name)).toEqual(['default', 'costume4', 'costume3', 'costume2'])
  })
  it('should set default costume to be correctly after call addCostumeAfter', () => {
    const sprite = new Sprite(new FS(), 'sprite1')
    const costume1 = makeCostume('default')
    const costume2 = makeCostume('costume2')
    const costume3 = makeCostume('costume3')
    const costume4 = makeCostume('costume4')
    // ['default']
    sprite.addCostume(costume1)
    // default is costume1
    sprite.setDefaultCostume(costume1.id)
    expect(sprite.defaultCostume).toBe(costume1)

    // ['default', 'costume4']
    sprite.addCostumeAfter(costume4, costume1.id)
    // default is costume4
    sprite.setDefaultCostume(costume4.id)

    // ['default', 'costume3', 'costume4']
    sprite.addCostumeAfter(costume3, costume1.id)
    // ['default', 'costume2', 'costume3', 'costume4']
    sprite.addCostumeAfter(costume2, costume1.id)

    expect(sprite.costumes.map(({ name }) => name)).toEqual(['default', 'costume2', 'costume3', 'costume4'])
    expect(sprite.defaultCostume).toBe(costume4)
  })

  it('should add animation after correctly', () => {
    const sprite = new Sprite(new FS(), 'MySprite')
    const animation1 = new Animation('animation1')
    const animation2 = new Animation('animation2')
    const animation3 = new Animation('animation3')
    sprite.addAnimation(animation1)
    sprite.addAnimation(animation2)
    sprite.addAnimation(animation3)

    const animation4 = new Animation('animation4')
    sprite.addAnimationAfter(animation4, animation2.id)

    expect(sprite.animations.map((a) => a.name)).toEqual(['animation1', 'animation2', 'animation4', 'animation3'])
  })

  it('should be ok to add a costume that already belongs to another sprite', () => {
    const sprite1 = new Sprite(new FS(), 'sprite1')
    const sprite2 = new Sprite(new FS(), 'sprite2')
    const costume = makeCostume('costume1')
    sprite1.addCostume(costume)
    expect(costume.parent).toBe(sprite1)
    sprite1.removeCostume(costume.id)
    sprite2.addCostume(costume)
    expect(costume.parent).toBe(sprite2)
    expect(sprite1.costumes.length).toBe(0)
    expect(sprite2.costumes.length).toBe(1)
  })

  it('should be ok to add an animation that already belongs to another sprite', () => {
    const sprite1 = new Sprite(new FS(), 'sprite1')
    const sprite2 = new Sprite(new FS(), 'sprite2')
    const animation = new Animation('animation1')
    sprite1.addAnimation(animation)
    expect(animation.sprite).toBe(sprite1)
    sprite1.removeAnimation(animation.id)
    sprite2.addAnimation(animation)
    expect(animation.sprite).toBe(sprite2)
    expect(sprite1.animations.length).toBe(0)
    expect(sprite2.animations.length).toBe(1)
  })
})
