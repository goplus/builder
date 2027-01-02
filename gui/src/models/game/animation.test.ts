import { nextTick } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import { delayFile } from '@/utils/test'
import { fromText, toConfig, type Files } from '../common/file'
import { FS } from '../common/fs'
import { GameProject } from './project'
import { Sprite } from './sprite'
import { Costume } from './costume'
import { Sound } from './sound'
import { Animation, AnimationSoundPlayback } from './animation'

vi.mock('@/apis/aigc', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/apis/aigc')>()),
  generateProjectDescription: vi.fn().mockResolvedValue('Mocked project description for testing')
}))

function mockFile(name = 'mocked') {
  return fromText(name, Math.random() + '')
}

function makeProject() {
  const project = new GameProject(new FS())
  const sprite = new Sprite(new FS(), 'MySprite')
  const costume = new Costume(new FS(), 'default', mockFile())
  sprite.addCostume(costume)
  const animationCostumes = Array.from({ length: 3 }, (_, i) => new Costume(new FS(), `a${i}`, mockFile()))
  const animation = Animation.create('default', animationCostumes)
  sprite.addAnimation(animation)
  const sound = new Sound(new FS(), 'sound', mockFile())
  project.addSprite(sprite)
  project.addSound(sound)
  return project
}

describe('Animation', () => {
  it.each([0, 2])('should restore frame names and use default FPS for zero duration %s', (duration) => {
    const animation = new Animation('animation', { duration })
    const costumes = [new Costume(new FS(), '', mockFile()), new Costume(new FS(), 'a'.repeat(101), mockFile())]
    animation.setCostumes(costumes, true)
    expect(animation.costumes.map((c) => c.name)).toEqual(['', 'a'.repeat(101)])
    expect(animation.costumes.every((c) => c.parent === animation)).toBe(true)
    expect(animation.duration).toBe(duration || 0.2)
    const clone = animation.clone()
    expect(clone.duration).toBe(duration || 0.2)
    expect(clone.costumes.map((c) => c.name)).toEqual(['', 'a'.repeat(101)])
  })

  it('should correct frame names and initialize duration by default', () => {
    const animation = new Animation('animation')
    const costume = new Costume(new FS(), '', mockFile())
    animation.setCostumes([costume])
    expect(costume.name).toBe('costume1')
    expect(costume.parent).toBe(animation)
    expect(animation.duration).toBe(0.1)
  })

  it('should work well', () => {
    const project = makeProject()
    const sprite = project.sprites[0]
    const animation = sprite.animations[0]
    expect(animation.name).toBe('default')
    expect(animation.costumes.length).toBe(3)
    expect(animation.duration).toBe(3 / 10)
    expect(animation.sound).toBeNull()

    animation.setDuration(1)
    expect(animation.duration).toBe(1)
  })

  it('should work well with sound', () => {
    const project = makeProject()
    const sprite = project.sprites[0]
    const animation = sprite.animations[0]
    animation.setSound(project.sounds[0].id)
    expect(animation.sound).toBe(project.sounds[0].id)

    const sound2 = new Sound(new FS(), 'sound2', mockFile())
    project.addSound(sound2)
    animation.setSound(sound2.id)
    expect(animation.sound).toBe(sound2.id)

    animation.setSound(null)
    expect(animation.sound).toBeNull()

    animation.setSound(project.sounds[0].id)
    expect(animation.sound).toBe(project.sounds[0].id)
  })

  it('should work well with sound renaming', async () => {
    const project = makeProject()
    const sprite = project.sprites[0]
    const animation = sprite.animations[0]
    animation.setSound(project.sounds[0].id)
    await nextTick()
    project.sounds[0].setName('newSound')
    await nextTick()
    const newSound = project.sounds.find((s) => s.id === animation.sound)
    expect(newSound?.name).toBe('newSound')
  })

  it('should work well with sound deletion', async () => {
    const project = makeProject()
    const sprite = project.sprites[0]
    const animation = sprite.animations[0]
    animation.setSound(project.sounds[0].id)
    await nextTick()
    project.removeSound(project.sounds[0].id)
    await nextTick()
    expect(animation.sound).toBeNull()
  })

  it('should work correctly while project loads', async () => {
    const project = makeProject()
    project.sprites[0].animations[0].setSound(project.sounds[0].id)

    const { metadata, files } = await project.export()
    const delayedFiles: Files = Object.fromEntries(
      Object.entries(files).map(([path, file]) => [path, delayFile(file!, 0)])
    )
    const newProject = new GameProject(new FS())
    await newProject.load({ metadata, files: delayedFiles })
    expect(newProject.sprites[0].animations[0].sound).toBe(newProject.sounds[0].id)
  })

  it('should be able to keep the id upon export and import. if the id is not provided, it should be generated', async () => {
    const project = makeProject()
    const sprite = project.sprites[0]
    const animation = sprite.animations[0]
    const id = animation.id
    // id should be not null and not empty
    expect(id).not.toBeNull()

    const { metadata, files } = await project.export()
    const newProject = new GameProject(new FS())
    await newProject.load({ metadata, files })
    const newSprite = newProject.sprites[0]
    const newAnimation = newSprite.animations[0]
    expect(newAnimation.id).toBe(id)
  })
  it('should not export id if includeId is false', async () => {
    const project = makeProject()
    const sprite = project.sprites[0]
    const animation = sprite.animations[0]
    const id = animation.id
    // id should be not null and not empty
    expect(id).not.toBeNull()

    const exportedId = animation.buildConfig({
      includeId: false,
      sounds: project.sounds
    }).builder_id
    expect(exportedId).toBeUndefined()
  })

  it('updates legacy numeric endpoints as other costumes move without rewriting the frames', () => {
    const sprite = new Sprite(new FS(), 'Hero')
    const costumes = ['idle', 'one', 'two', 'three'].map((name) => new Costume(new FS(), name, mockFile()))
    for (const c of costumes) sprite.addCostume(c)
    const original = { from: 3, to: 1, fps: 9, custom: 'retained' }
    const animation = Animation.load('back', original, costumes, { sounds: [] })
    sprite.addAnimation(animation)
    const frame = vi.spyOn(costumes[1], 'buildConfig')
    sprite.removeCostume(costumes[0].id)
    expect(animation.buildConfig({ sounds: [] })).toEqual({ ...original, from: 2, to: 0 })
    expect(frame).not.toHaveBeenCalled()
  })

  it('should export once sound playback using onStart', () => {
    const project = makeProject()
    const sprite = project.sprites[0]
    const animation = sprite.animations[0]
    animation.setSound(project.sounds[0].id)

    const config = animation.buildConfig({ sounds: project.sounds })
    expect(config.onStart).toEqual({ play: project.sounds[0].name })
    expect(config.onPlay).toBeUndefined()
  })

  it('should export loop sound playback using onPlay', () => {
    const project = makeProject()
    const sprite = project.sprites[0]
    const animation = sprite.animations[0]
    animation.setSound(project.sounds[0].id)
    animation.setSoundPlayback(AnimationSoundPlayback.Loop)

    const config = animation.buildConfig({ sounds: project.sounds })
    expect(config.onPlay).toEqual({ play: project.sounds[0].name })
    expect(config.onStart).toBeUndefined()
  })

  it('should load loop sound playback from onPlay', () => {
    const project = makeProject()
    const sprite = project.sprites[0]
    const costumes = sprite.costumes
    const sounds = project.sounds

    const animation = Animation.load(
      'default',
      {
        frameFrom: costumes[0].name,
        frameTo: costumes[0].name,
        onPlay: { play: sounds[0].name }
      },
      costumes,
      { sounds }
    )
    expect(animation.sound).toBe(sounds[0].id)
    expect(animation.soundPlayback).toBe(AnimationSoundPlayback.Loop)
  })

  it('should load once sound playback from onStart', () => {
    const project = makeProject()
    const sprite = project.sprites[0]
    const costumes = sprite.costumes
    const sounds = project.sounds

    const animation = Animation.load(
      'default',
      {
        frameFrom: costumes[0].name,
        frameTo: costumes[0].name,
        onStart: { play: sounds[0].name }
      },
      costumes,
      { sounds }
    )
    expect(animation.soundPlayback).toBe(AnimationSoundPlayback.Once)
  })

  it('should preserve once sound playback through project export and load', async () => {
    const project = makeProject()
    const animation = project.sprites[0].animations[0]
    animation.setSound(project.sounds[0].id)

    const { metadata, files } = await project.export()
    const spriteConfig = (await toConfig(files['assets/sprites/MySprite/index.json']!)) as {
      fAnimations: Record<string, { onPlay?: unknown; onStart?: unknown }>
    }
    expect(spriteConfig.fAnimations.default.onStart).toEqual({ play: project.sounds[0].name })
    expect(spriteConfig.fAnimations.default.onPlay).toBeUndefined()

    const newProject = new GameProject(new FS())
    await newProject.load({ metadata, files })
    expect(newProject.sprites[0].animations[0].sound).toBe(newProject.sounds[0].id)
    expect(newProject.sprites[0].animations[0].soundPlayback).toBe(AnimationSoundPlayback.Once)
  })

  it('should preserve loop sound playback through project export and load', async () => {
    const project = makeProject()
    const animation = project.sprites[0].animations[0]
    animation.setSound(project.sounds[0].id)
    animation.setSoundPlayback(AnimationSoundPlayback.Loop)

    const { metadata, files } = await project.export()
    const spriteConfig = (await toConfig(files['assets/sprites/MySprite/index.json']!)) as {
      fAnimations: Record<string, { onPlay?: unknown; onStart?: unknown }>
    }
    expect(spriteConfig.fAnimations.default.onPlay).toEqual({ play: project.sounds[0].name })
    expect(spriteConfig.fAnimations.default.onStart).toBeUndefined()

    const newProject = new GameProject(new FS())
    await newProject.load({ metadata, files })
    expect(newProject.sprites[0].animations[0].sound).toBe(newProject.sounds[0].id)
    expect(newProject.sprites[0].animations[0].soundPlayback).toBe(AnimationSoundPlayback.Loop)
  })

  it('should clone well', () => {
    const project = makeProject()
    const sprite = project.sprites[0]
    const animation = sprite.animations[0]
    animation.setSoundPlayback(AnimationSoundPlayback.Loop)
    const clonedAnimation = animation.clone()
    expect(clonedAnimation.id).not.toBe(animation.id)
    expect(clonedAnimation.name).toBe(animation.name)
    expect(clonedAnimation.duration).toBe(animation.duration)
    expect(clonedAnimation.sound).toBe(animation.sound)
    expect(clonedAnimation.soundPlayback).toBe(animation.soundPlayback)
    expect(clonedAnimation.costumes.length).toBe(animation.costumes.length)
    for (let i = 0; i < clonedAnimation.costumes.length; i++) {
      expect(clonedAnimation.costumes[i].id).not.toBe(animation.costumes[i].id)
      expect(clonedAnimation.costumes[i].name).toBe(animation.costumes[i].name)
      expect(clonedAnimation.costumes[i].img).toBe(animation.costumes[i].img)
      expect(clonedAnimation.costumes[i].pivot).toEqual(animation.costumes[i].pivot)
      expect(clonedAnimation.costumes[i].faceRight).toBe(animation.costumes[i].faceRight)
      expect(clonedAnimation.costumes[i].bitmapResolution).toBe(animation.costumes[i].bitmapResolution)
    }
  })
})
