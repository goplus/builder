import { describe, expect, it } from 'vitest'
import { resolve as resolvePath } from '@/utils/path'
import { getFiles } from '../common/cloud/file'
import { File, fromText, type Files } from '../common/file'
import { FS } from '../common/fs'
import { Animation } from './animation'
import { Costume } from './costume'
import { Sprite } from './sprite'

function mockFile(name = 'mocked') {
  return fromText(name, Math.random() + '')
}

function makeSprite() {
  const sprite = new Sprite(new FS(), 'MySprite')
  const costume = new Costume(new FS(), 'default', mockFile())
  sprite.addCostume(costume)
  const animationCostumes = Array.from({ length: 3 }, (_, i) => new Costume(new FS(), `a${i}`, mockFile()))
  const animation = Animation.create('default', animationCostumes)
  sprite.addAnimation(animation)
  return { sprite, costume }
}

describe('Costume', () => {
  it.each(['', 'a'.repeat(101)])('should restore a name outside interactive constraints (%s)', (name) => {
    const costume = new Costume(new FS(), 'costume', mockFile())
    expect(() => costume.setName(name)).toThrow('invalid name')
    costume.setName(name, true)
    expect(costume.name).toBe(name)
  })

  it('should clone correctly', () => {
    const { sprite, costume } = makeSprite()

    const clone = costume.clone()
    expect(clone.id).not.toEqual(costume.id)
    expect(clone.name).toEqual(costume.name)
    expect(clone.img).toEqual(costume.img)
    expect(clone.pivot).toEqual(costume.pivot)
    expect(clone.faceRight).toEqual(costume.faceRight)
    expect(clone.bitmapResolution).toEqual(costume.bitmapResolution)

    sprite.addCostume(clone)
    expect(clone.parent).toEqual(sprite)
  })

  it('should populate file metadata size when loading with image dimensions', () => {
    const basePath = '/assets'
    const assetPath = 'sprites/costume.png'
    const file = new File('costume.png', async () => new ArrayBuffer(0), {
      type: 'image/png',
      meta: {}
    })
    expect(file.meta.imgSize).toBeUndefined()
    const files: Files = {
      [resolvePath(basePath, assetPath)]: file
    }

    const costume = Costume.load(
      {
        name: 'CostumeA',
        path: assetPath,
        bitmapResolution: 2,
        imageWidth: 200,
        imageHeight: 300
      },
      files,
      { basePath, includeId: false }
    )

    expect(costume.img.meta.imgSize).toEqual({ width: 200, height: 300 })
    expect(file.meta.imgSize).toEqual({ width: 200, height: 300 })
  })

  it('should include metadata image size when exporting', () => {
    const file = new File('sprite.png', async () => new ArrayBuffer(0), {
      type: 'image/png',
      meta: {
        imgSize: {
          width: 320,
          height: 240
        }
      }
    })
    const costume = new Costume(new FS(), 'CostumeB', file, {
      id: 'costume-id',
      bitmapResolution: 2,
      pivot: { x: 5, y: 10 },
      faceRight: 1
    })

    const config = costume.buildConfig()

    expect(config.imageWidth).toEqual(320)
    expect(config.imageHeight).toEqual(240)
  })

  it('should preserve slash-containing names after loading from cloud files', () => {
    const fs = new FS()
    const basePath = 'assets/sprites/Sprite'
    const costume = new Costume(fs.cd(basePath), '=/', fromText('source.svg', '<svg />'))
    const config = costume.buildConfig()
    const files = fs.toFiles()
    const fileCollection = Object.fromEntries(Object.keys(files).map((path) => [path, 'data:,']))
    const cloudFiles = getFiles(fileCollection)
    const loadedFS = FS.fromFiles(cloudFiles)
    const loaded = Costume.load(config, cloudFiles, { basePath }, undefined, loadedFS)

    expect(config.path).toBe('costume-=%2F.svg')
    expect(loaded.buildConfig().path).toBe(config.path)
    expect(Object.keys(loadedFS.toFiles())).toEqual(Object.keys(files))
  })
})
