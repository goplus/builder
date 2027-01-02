import { describe, expect, it } from 'vitest'

import { FS } from '../common/fs'
import { fromText, toConfig } from '../common/file'
import { GameProject } from './project'
import { Sprite } from './sprite'
import { Costume } from './costume'
import { Sound } from './sound'
import { Animation } from './animation'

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
  animation.setSound(sound.id)
  return project
}

describe('Sound', () => {
  it('should clone correctly', () => {
    const project = makeProject()
    const sound = project.sounds[0]

    const clone = sound.clone()
    expect(clone.id).not.toEqual(sound.id)
    expect(clone.name).toEqual(sound.name)
    expect(clone.rate).toEqual(sound.rate)
    expect(clone.file).toEqual(sound.file)
    expect(clone.sampleCount).toEqual(sound.sampleCount)
    expect(clone.assetMetadata).toEqual(sound.assetMetadata)
    expect(clone.extraConfig).toEqual(sound.extraConfig)

    project.addSound(clone)
    expect(clone._project).toEqual(project)

    const sprite = project.sprites[0]
    const animation = sprite.animations[0]
    expect(animation.sound).not.toBe(clone.id)
  })

  it('copies only the audio and standalone sound config into an asset', async () => {
    const files = {
      'assets/sounds/laser/index.json': fromText(
        'index.json',
        '{"builder_id":"id","builder_assetMetadata":{"name":"source"},"path":"./Audio.MP3","custom":1}'
      ),
      'assets/sounds/laser/Audio.MP3': fromText('Audio.MP3', 'sound'),
      'assets/sounds/laser/README': fromText('README', 'unrelated')
    }
    const fs = FS.fromFiles(files)
    const [sound] = await Sound.loadAll(files, {}, fs)
    const target = new FS()
    sound.clone(false, target, true)
    const snapshot = target.toFiles()
    expect(Object.keys(snapshot).sort()).toEqual(['assets/sounds/laser/index.json', 'assets/sounds/laser/sound.MP3'])
    expect(await toConfig(snapshot['assets/sounds/laser/index.json']!)).toEqual({
      path: 'sound.MP3',
      rate: 0,
      sampleCount: 0,
      custom: 1
    })
    expect(fs.get('assets/sounds/laser/index.json')).toBe(files['assets/sounds/laser/index.json'])
  })

  it('uses the logical name as the resource directory and a fixed filename', async () => {
    const fs = new FS()
    new Sound(fs, 'laser', fromText('sound.mp3', 'sound'))
    const files = fs.toFiles()

    expect(Object.keys(files).sort()).toEqual(['assets/sounds/laser/index.json', 'assets/sounds/laser/sound.mp3'])
    expect(await toConfig(files['assets/sounds/laser/index.json']!)).toMatchObject({
      path: 'sound.mp3'
    })
    await expect(Sound.loadAll(files)).resolves.toMatchObject([{ name: 'laser' }])
  })
})
