import { describe, it, expect, vi } from 'vitest'
import { TimeoutException } from '@/utils/exception'
import { ProjectType } from '@/apis/project'
import { History } from '@/components/editor/common/history'
import { cloudHelpers, getFiles } from '../common/cloud'
import { Sprite, State } from './sprite'
import { Animation } from './animation'
import { Sound } from './sound'
import { Costume } from './costume'
import { fromConfig, fromText, toConfig, type Files } from '../common/file'
import * as hashHelper from '../common/hash'
import { Backdrop } from './backdrop'
import { SpriteGen } from './gen/sprite-gen'
import { BackdropGen } from './gen/backdrop-gen'
import { Monitor } from './widget/monitor'
import { GameProject, projectConfigFilePath, type RawProjectConfig, type ScreenshotTaker } from './project'
import { FontFamily } from './font'

function mockFile(name = 'mocked') {
  return fromText(name, Math.random() + '')
}

function makeProject(screenshotTaker: ScreenshotTaker | null = async () => mockFile()) {
  const project = new GameProject()
  const sound = new Sound('sound', mockFile())
  project.addSound(sound)

  const backdrop = new Backdrop('backdrop', mockFile())
  project.stage.addBackdrop(backdrop)
  const widget = new Monitor('monitor', {
    x: 10,
    y: 20,
    label: 'Score',
    variableName: 'score'
  })
  project.stage.addWidget(widget)

  const sprite = new Sprite('MySprite')
  const costume = new Costume('default', mockFile())
  sprite.addCostume(costume)
  const animationCostumes = Array.from({ length: 3 }, (_, i) => new Costume(`a${i}`, mockFile()))
  const animation = Animation.create('default', animationCostumes)
  sprite.addAnimation(animation)
  project.addSprite(sprite)
  if (screenshotTaker != null) project.bindScreenshotTaker(screenshotTaker)
  return project
}

describe('Project', () => {
  it.each(['png', 'svg'])('preserves empty image names across cloud save and reload (%s)', async (ext) => {
    cloudHelpers.setConfig({ baseUrl: 'https://usercontent.example', bucket: 'test' })
    const project = new GameProject()
    const sprite = new Sprite('thumbnail')
    const contents = ['blank costume', 'named costume', 'blank backdrop', 'named backdrop', 'animation frame']
    const images = contents.map((content) => fromText(`md5.${ext}`, content))
    sprite.addCostume(new Costume('', images[0]), true)
    sprite.addCostume(new Costume('costume-', images[1]), true)
    project.stage.addBackdrop(new Backdrop('', images[2]), true)
    project.stage.addBackdrop(new Backdrop('backdrop-', images[3]), true)
    const animation = new Animation('')
    animation.setCostumes([new Costume('', images[4])], true)
    sprite.addAnimation(animation, true)
    sprite.setAnimationBoundStates(animation.id, [State.Default])
    project.addSprite(sprite)

    const expectedPaths = [
      `assets/sprites/thumbnail/costume-.${ext}`,
      `assets/sprites/thumbnail/costume-costume-.${ext}`,
      `assets/backdrop-.${ext}`,
      `assets/backdrop-backdrop-.${ext}`,
      `assets/sprites/thumbnail/costume-__animation__.${ext}`
    ]
    for (let round = 0; round < 3; round++) {
      const files = project.exportFiles()
      expect(
        Object.keys(files)
          .filter((path) => path.endsWith(`.${ext}`))
          .sort()
      ).toEqual([...expectedPaths].sort())
      for (const [index, path] of expectedPaths.entries()) {
        expect(await files[path]!.arrayBuffer()).toEqual(await images[index].arrayBuffer())
      }
      const fileCollection = Object.fromEntries(
        await Promise.all(
          Object.entries(files).map(async ([path, file]) => {
            const bytes = new Uint8Array(await file!.arrayBuffer())
            return [path, `data:application/octet-stream;base64,${btoa(String.fromCharCode(...bytes))}`]
          })
        )
      )
      await project.loadFiles(getFiles(fileCollection))
      const loadedSprite = project.sprites[0]
      expect(loadedSprite.costumes.map((c) => c.name)).toEqual(['', 'costume-'])
      expect(project.stage.backdrops.map((b) => b.name)).toEqual(['', 'backdrop-'])
      expect(loadedSprite.animations[0].name).toBe('')
      expect(loadedSprite.animations[0].costumes[0].name).toBe('')
      expect(loadedSprite.getAnimationBoundStates(loadedSprite.animations[0].id)).toContain(State.Default)
      const loadedImages = [
        ...loadedSprite.costumes.map((c) => c.img),
        ...project.stage.backdrops.map((b) => b.img),
        loadedSprite.animations[0].costumes[0].img
      ]
      for (const image of loadedImages) {
        expect(image.type).toBe(ext === 'png' ? 'image/png' : 'image/svg+xml')
      }
    }
  })

  it('preserves a directory tilemap and its resources across project save and reload', async () => {
    const mapPath = 'assets/tilemaps/river/tilemap.json'
    const texturePath = 'assets/tilemaps/river/textures/water.png'
    const files: Files = {
      [projectConfigFilePath]: fromConfig('index.json', { tilemapPath: 'tilemaps/river' }),
      [mapPath]: fromConfig('tilemap.json', {
        version: 1,
        tileset: { physics_layers: [{ collision_layer: 2, collision_mask: 1 }] }
      }),
      [texturePath]: mockFile('water.png')
    }
    const project = new GameProject()
    await project.loadFiles(files)

    const exported = project.exportFiles()
    expect(await toConfig(exported[projectConfigFilePath]!)).toMatchObject({ tilemapPath: 'tilemaps/river' })
    expect(exported[mapPath]).toBe(files[mapPath])
    expect(exported[texturePath]).toBe(files[texturePath])

    await project.loadFiles(exported)
    expect(project.tilemap?.tilemapPath).toBe('tilemaps/river')
    expect(project.exportFiles()[mapPath]).toBe(files[mapPath])
  })

  it('should restore persisted asset names and references without interactive corrections', async () => {
    const longName = 'a'.repeat(101)
    const spriteName = 'not an identifier'
    const files: Files = {
      [projectConfigFilePath]: fromConfig('index.json', {
        backdrops: [{ name: '', path: 'blank.png', x: 0, y: 0 }],
        backdropIndex: 0,
        camera: { on: spriteName },
        zorder: [spriteName, { type: 'monitor', name: longName, mode: 1, val: 'score' }],
        fontPreferences: ['default']
      }),
      'assets/blank.png': mockFile('blank.png'),
      [`assets/sprites/${spriteName}/index.json`]: fromConfig('index.json', {
        builder_id: 'sprite-id',
        costumes: [
          { name: '', path: 'blank.png' },
          { name: longName, path: 'long.png' },
          { name: '__animation__', path: 'frame.png' }
        ],
        costumeIndex: 0,
        fAnimations: { '': { frameFrom: '__animation__', frameTo: '__animation__', onStart: { play: longName } } },
        defaultAnimation: '',
        animBindings: { die: '' }
      }),
      [`assets/sprites/${spriteName}/blank.png`]: mockFile('blank.png'),
      [`assets/sprites/${spriteName}/long.png`]: mockFile('long.png'),
      [`assets/sprites/${spriteName}/frame.png`]: mockFile('frame.png'),
      [`assets/sounds/${longName}/index.json`]: fromConfig('index.json', { path: 'sound.wav' }),
      [`assets/sounds/${longName}/sound.wav`]: mockFile('sound.wav')
    }
    const project = new GameProject()
    await project.loadFiles(files)

    const assertRestored = () => {
      const sprite = project.sprites[0]
      const animation = sprite.animations[0]
      const sound = project.sounds[0]
      const stage = project.stage
      expect(sprite.name).toBe(spriteName)
      expect(sprite.project).toBe(project)
      expect(sprite.costumes.map((c) => c.name)).toEqual(['', longName])
      expect(sprite.costumes.every((c) => c.parent === sprite)).toBe(true)
      expect(sprite.defaultCostume).toBe(sprite.costumes[0])
      expect(animation.name).toBe('')
      expect(animation.sprite).toBe(sprite)
      expect(animation.costumes[0].name).toBe('')
      expect(animation.costumes[0].parent).toBe(animation)
      expect(sprite.getAnimationBoundStates(animation.id)).toEqual([State.Default, State.Die])
      expect(animation.sound).toBe(sound.id)
      expect(sound.name).toBe(longName)
      expect(sound._project).toBe(project)
      expect(project.cameraFollowSprite).toBe(sprite)
      expect(project.zorder).toEqual([sprite.id])
      expect(stage.defaultBackdrop?.name).toBe('')
      expect(stage.backdrops[0].stage).toBe(stage)
      expect(stage.widgets[0].name).toBe(longName)
      expect(stage.widgets[0].stage).toBe(stage)
      expect(stage.widgetsZorder).toEqual([stage.widgets[0].id])
    }
    assertRestored()
    const exported = project.exportFiles()
    const hash = await hashHelper.hashFiles(exported)
    await project.loadFiles(exported)
    assertRestored()
    expect(await hashHelper.hashFiles(project.exportFiles())).toBe(hash)

    const history = new History(project)
    await history.doAction({ name: { en: 'Move sprite', zh: '移动精灵' } }, () => project.sprites[0].setX(20))
    await history.undo()
    assertRestored()
    await history.redo()
    assertRestored()
    expect(project.sprites[0].x).toBe(20)

    const [sprite] = project.sprites
    const [sound] = project.sounds
    const [widget] = project.stage.widgets
    project.removeSprite(sprite.id)
    project.removeSound(sound.id)
    project.stage.removeWidget(widget.id)
    expect(sprite.project).toBeNull()
    expect(sound._project).toBeNull()
    expect(widget.stage).toBeNull()
  })

  it('should restore names when inserting assets after a reference', () => {
    const project = makeProject()
    const originalSprite = project.sprites[0]
    const sprite = new Sprite('not an identifier')
    project.addSpriteAfter(sprite, originalSprite.id, true)
    expect(project.sprites[1]).toBe(sprite)
    expect(sprite.name).toBe('not an identifier')
    expect(sprite.project).toBe(project)
    expect(project.zorder).toEqual([originalSprite.id, sprite.id])

    const costume = new Costume('', mockFile())
    originalSprite.addCostumeAfter(costume, originalSprite.costumes[0].id, true)
    expect(originalSprite.costumes[1]).toBe(costume)
    expect(costume.name).toBe('')
    expect(costume.parent).toBe(originalSprite)

    const animation = new Animation('')
    originalSprite.addAnimationAfter(animation, originalSprite.animations[0].id, true)
    expect(originalSprite.animations[1]).toBe(animation)
    expect(animation.name).toBe('')
    expect(animation.sprite).toBe(originalSprite)

    const sound = new Sound('', mockFile())
    project.addSoundAfter(sound, project.sounds[0].id, true)
    expect(project.sounds[1]).toBe(sound)
    expect(sound.name).toBe('')
    expect(sound._project).toBe(project)

    const stage = project.stage
    const backdrop = new Backdrop('', mockFile())
    stage.addBackdropAfter(backdrop, stage.backdrops[0].id, true)
    expect(stage.backdrops[1]).toBe(backdrop)
    expect(backdrop.name).toBe('')
    expect(backdrop.stage).toBe(stage)

    const originalWidget = stage.widgets[0]
    const widget = new Monitor('', { variableName: 'score' })
    stage.addWidgetAfter(widget, originalWidget.id, true)
    expect(stage.widgets[1]).toBe(widget)
    expect(widget.name).toBe('')
    expect(widget.stage).toBe(stage)
    expect(stage.widgetsZorder).toEqual([originalWidget.id, widget.id])
    expect(stage.export()[0].widgets?.map((w) => w.name)).toEqual(['monitor', ''])
  })

  it('should still correct names when interactively adding assets', () => {
    const project = new GameProject()
    const sprite = new Sprite('not an identifier')
    project.addSprite(sprite)
    expect(sprite.name).toBe('NotAnIdentifier')
    const costume = new Costume('', mockFile())
    sprite.addCostume(costume)
    expect(costume.name).toBe('costume1')
    const duplicate = new Costume('costume1', mockFile())
    sprite.addCostumeAfter(duplicate, costume.id)
    expect(duplicate.name).toBe('costume2')
    const animation = new Animation('')
    sprite.addAnimation(animation)
    expect(animation.name).toBe('animation1')
    const sound = new Sound('', mockFile())
    project.addSound(sound)
    expect(sound.name).toBe('sound1')
    const backdrop = new Backdrop('', mockFile())
    project.stage.addBackdrop(backdrop)
    expect(backdrop.name).toBe('backdrop1')
    const widget = new Monitor('', { variableName: 'score' })
    project.stage.addWidget(widget)
    expect(widget.name).toBe('widget1')
  })

  it('should preserve animation sound with exportGameFiles & loadGameFiles', async () => {
    const project = makeProject()
    const sprite = project.sprites[0]
    const animation = sprite.animations[0]
    animation.setSound(project.sounds[0].id)

    const files = project.exportFiles()
    await project.loadFiles(files)
    expect(project.sprites[0].animations[0].sound).toBe(project.sounds[0].id)
  })

  it('should preserve order for sprites & sounds however files are sorted', async () => {
    const project = makeProject()

    project.sprites[0].setName('MySprite1')
    const sprite3 = new Sprite('MySprite3')
    project.addSprite(sprite3)
    const sprite2 = new Sprite('MySprite2')
    project.addSprite(sprite2)

    project.sounds[0].setName('sound1')
    const sound3 = new Sound('sound3', mockFile())
    project.addSound(sound3)
    const sound2 = new Sound('sound2', mockFile())
    project.addSound(sound2)

    const files = project.exportFiles()

    const reversedFiles = Object.keys(files)
      .reverse()
      .reduce<Files>((acc, key) => {
        acc[key] = files[key]
        return acc
      }, {})
    await project.loadFiles(reversedFiles)
    expect(project.sprites.map((s) => s.name)).toEqual(['MySprite1', 'MySprite3', 'MySprite2'])
    expect(project.sounds.map((s) => s.name)).toEqual(['sound1', 'sound3', 'sound2'])

    const shuffledFiles = Object.keys(files)
      .sort(() => Math.random() - 0.5)
      .reduce<Files>((acc, key) => {
        acc[key] = files[key]
        return acc
      }, {})
    await project.loadFiles(shuffledFiles)
    expect(project.sprites.map((s) => s.name)).toEqual(['MySprite1', 'MySprite3', 'MySprite2'])
    expect(project.sounds.map((s) => s.name)).toEqual(['sound1', 'sound3', 'sound2'])
  })

  it('should preserve information after export & load', async () => {
    const project = makeProject()
    const files = project.exportFiles()
    const hash = await hashHelper.hashFiles(files)
    await project.loadFiles(files)
    const files2 = project.exportFiles()
    const hash2 = await hashHelper.hashFiles(files2)
    expect(hash).toBe(hash2)
  })

  it('keys the project by its ID unless a key is set', () => {
    const project = makeProject()
    expect(project.key).toBeNull()
    project.setMetadata({ id: '42' })
    expect(project.key).toBe('project:42')
    project.setKey('course:7')
    expect(project.key).toBe('course:7')
    project.setKey(null)
    expect(project.key).toBe('project:42')
  })

  it('preserves project and monitor font preferences and bundled font files', async () => {
    const project = new GameProject()
    project.setFontPreferences(['basic-chinese', 'default'])
    const fontFiles = {
      'basic-chinese': fromText('basic-chinese.otf', 'project font'),
      'monitor-only': fromText('monitor.otf', 'monitor font')
    }
    for (const [name, file] of Object.entries(fontFiles)) {
      project.addFont(new FontFamily(name, file))
    }
    const fontPreferences = ['Unknown Family', 'monitor-only', 'default']
    project.stage.addWidget(new Monitor('score', { variableName: 'score', fontPreferences }))
    project.stage.addWidget(new Monitor('empty', { variableName: 'empty', fontPreferences: [] }))
    project.stage.addWidget(new Monitor('inherited', { variableName: 'inherited' }))

    const files = project.exportFiles()
    const config = await toConfig(files[projectConfigFilePath]!)
    expect(config).toMatchObject({ fontPreferences: ['basic-chinese', 'default'] })
    const loaded = new GameProject()
    await loaded.loadFiles(files)

    expect(loaded.fontPreferences).toEqual(['basic-chinese', 'default'])
    expect(loaded.fonts.map((font) => font.name)).toEqual(['basic-chinese', 'monitor-only'])
    expect(loaded.stage.widgets.map((monitor) => monitor.fontPreferences)).toEqual([fontPreferences, [], null])
    const reexported = loaded.exportFiles()
    expect(await toConfig(reexported[projectConfigFilePath]!)).toEqual(config)
    for (const [name, file] of Object.entries(fontFiles)) {
      expect(await reexported[`assets/fonts/${name}/font.otf`]!.arrayBuffer()).toEqual(await file.arrayBuffer())
    }
  })

  it('should reject duplicate font names', () => {
    const project = new GameProject()
    project.addFont(new FontFamily('custom', mockFile('font-1.otf')))

    expect(() => project.addFont(new FontFamily('custom', mockFile('font-2.otf')))).toThrow(
      'font custom already exists'
    )
  })

  it('should export with existing thumbnail after screenshot taker unbound', async () => {
    const project = makeProject(null)
    const thumbnail = mockFile('thumbnail')
    const unbindScreenshotTaker = project.bindScreenshotTaker(async () => thumbnail)

    // Schedule the debounced update first, then flush it immediately for a deterministic assertion.
    project['updateThumbnail']()
    await project['updateThumbnail'].flush()
    unbindScreenshotTaker()

    const { metadata } = await project.export()
    expect(metadata.type).toBe(ProjectType.Game)
    expect(metadata.thumbnail).toBe(thumbnail)
  })

  it('should stop waiting for screenshot after timeout when exporting', async () => {
    vi.useFakeTimers()
    const project = makeProject(null)
    const signalPromise = new Promise<AbortSignal>((resolve) => {
      project.bindScreenshotTaker((_name, signal) => {
        if (signal == null) throw new Error('abort signal expected')
        resolve(signal)
        return new Promise((_, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason))
        })
      })
    })

    let settled = false
    const exportPromise = project.export().then((result) => {
      settled = true
      return result
    })

    const signal = await signalPromise
    expect(settled).toBe(false)

    await vi.advanceTimersByTimeAsync(2999)
    expect(settled).toBe(false)

    await vi.advanceTimersByTimeAsync(100)
    expect(settled).toBe(true)

    const { metadata } = await exportPromise
    expect(signal.aborted).toBe(true)
    expect(signal.reason).toBeInstanceOf(TimeoutException)
    expect(metadata.thumbnail).toBeUndefined()
    vi.useRealTimers()
  })

  it('should move sprites correctly', async () => {
    const project = new GameProject()
    const sprite1 = new Sprite('sprite1')
    const sprite2 = new Sprite('sprite2')
    const sprite3 = new Sprite('sprite3')
    project.addSprite(sprite1)
    project.addSprite(sprite2)
    project.addSprite(sprite3)
    expect(project.sprites.map((s) => s.name)).toEqual(['sprite1', 'sprite2', 'sprite3'])
    expect(project.zorder).toEqual([sprite1.id, sprite2.id, sprite3.id])
    project.moveSprite(0, 1)
    expect(project.sprites.map((s) => s.name)).toEqual(['sprite2', 'sprite1', 'sprite3'])
    expect(project.zorder).toEqual([sprite1.id, sprite2.id, sprite3.id])
    project.moveSprite(2, 0)
    expect(project.sprites.map((s) => s.name)).toEqual(['sprite3', 'sprite2', 'sprite1'])
    expect(project.zorder).toEqual([sprite1.id, sprite2.id, sprite3.id])
  })

  it('should move sounds correctly', async () => {
    const project = new GameProject()
    const sound1 = new Sound('sound1', mockFile())
    const sound2 = new Sound('sound2', mockFile())
    const sound3 = new Sound('sound3', mockFile())
    project.addSound(sound1)
    project.addSound(sound2)
    project.addSound(sound3)
    expect(project.sounds.map((s) => s.name)).toEqual(['sound1', 'sound2', 'sound3'])
    project.moveSound(0, 1)
    expect(project.sounds.map((s) => s.name)).toEqual(['sound2', 'sound1', 'sound3'])
    project.moveSound(2, 0)
    expect(project.sounds.map((s) => s.name)).toEqual(['sound3', 'sound2', 'sound1'])
  })

  it('should audio attenuation be enabled when map size exceeds viewport size', async () => {
    const project = new GameProject()
    const stage = project.stage
    const viewport = project.viewportSize

    async function reloadProjectConfig() {
      const exports = project.exportFiles()
      return toConfig(exports[projectConfigFilePath]!) as RawProjectConfig
    }

    // initial map size equals to viewport size, so audio attenuation is disabled
    expect(stage.getMapSize()).toEqual(viewport)
    let projectConfig = await reloadProjectConfig()
    expect(projectConfig.audioAttenuation).toBe(0)

    // increase map width and height, audio attenuation should be enabled
    stage.setMapWidth(viewport.width + 100)
    stage.setMapHeight(viewport.height)
    projectConfig = await reloadProjectConfig()
    expect(projectConfig.audioAttenuation).toBe(1)

    // increase map width and height, audio attenuation should still be enabled
    stage.setMapWidth(viewport.width + 100)
    stage.setMapHeight(viewport.height + 200)
    projectConfig = await reloadProjectConfig()
    expect(projectConfig.audioAttenuation).toBe(1)

    // reset map size to equal to viewport size, audio attenuation should be disabled
    stage.setMapWidth(viewport.width)
    stage.setMapHeight(viewport.height)
    projectConfig = await reloadProjectConfig()
    expect(projectConfig.audioAttenuation).toBe(0)

    // increase map height, audio attenuation should be enabled
    stage.setMapHeight(viewport.height + 200)
    projectConfig = await reloadProjectConfig()
    expect(projectConfig.audioAttenuation).toBe(1)
  })

  describe('viewport size', () => {
    it.each([
      { width: 480, height: 360 },
      { width: 545, height: 307 },
      { width: 307, height: 545 }
    ])('preserves a $width × $height viewport independently of an expanded map', async (viewportSize) => {
      const project = new GameProject('owner', 'project', { viewportSize })
      expect(project.viewportSize).toEqual(viewportSize)
      expect(project.stage.getMapSize()).toEqual(viewportSize)

      const expandedMap = { width: viewportSize.width + 200, height: viewportSize.height + 100 }
      project.stage.setMapWidth(expandedMap.width)
      project.stage.setMapHeight(expandedMap.height)
      const exported = project.exportFiles()
      expect(await toConfig(exported[projectConfigFilePath]!)).toMatchObject({
        run: viewportSize,
        map: expandedMap
      })

      const loaded = new GameProject()
      await loaded.loadFiles(exported)
      expect(loaded.viewportSize).toEqual(viewportSize)
      expect(loaded.stage.getMapSize()).toEqual(expandedMap)
      expect(await toConfig(loaded.exportFiles()[projectConfigFilePath]!)).toMatchObject({
        run: viewportSize,
        map: expandedMap
      })
    })

    it('copies the initial viewport and keeps project instances independent', async () => {
      const initialViewport = { width: 307, height: 545 }
      const portrait = new GameProject('owner', 'portrait', { viewportSize: initialViewport })
      initialViewport.width = 900
      initialViewport.height = 1200
      expect(portrait.viewportSize).toEqual({ width: 307, height: 545 })
      expect(portrait.stage.getMapSize()).toEqual({ width: 307, height: 545 })

      const first = new GameProject()
      const second = new GameProject()
      await first.loadFiles(portrait.exportFiles())
      expect(first.viewportSize).toEqual({ width: 307, height: 545 })
      expect(second.viewportSize).toEqual({ width: 480, height: 360 })
      expect(second.stage.getMapSize()).toEqual({ width: 480, height: 360 })
      expect(new GameProject().viewportSize).toEqual({ width: 480, height: 360 })
    })

    it.each([
      { name: 'missing run config', config: {}, expected: { width: 480, height: 360 } },
      { name: 'null run config', config: { run: null }, expected: { width: 480, height: 360 } },
      { name: 'missing width', config: { run: { height: 545 } }, expected: { width: 480, height: 545 } },
      { name: 'missing height', config: { run: { width: 545 } }, expected: { width: 545, height: 360 } },
      { name: 'invalid width', config: { run: { width: 0, height: 545 } }, expected: { width: 480, height: 545 } },
      { name: 'invalid height', config: { run: { width: 545, height: -1 } }, expected: { width: 545, height: 360 } },
      {
        name: 'non-numeric dimensions',
        config: { run: { width: '307', height: '545' } },
        expected: { width: 480, height: 360 }
      },
      {
        name: 'non-finite dimensions',
        config: { run: { width: Infinity, height: NaN } },
        expected: { width: 480, height: 360 }
      }
    ])(
      'uses per-dimension defaults for $name instead of dimensions from the previous files',
      async ({ config, expected }) => {
        const project = new GameProject()
        await project.loadFiles({
          [projectConfigFilePath]: fromConfig('index.json', { run: { width: 307, height: 545 } })
        })
        await project.loadFiles({ [projectConfigFilePath]: fromConfig('index.json', config) })
        expect(project.viewportSize).toEqual(expected)
        expect(await toConfig(project.exportFiles()[projectConfigFilePath]!)).toMatchObject({ run: expected })
      }
    )

    it('preserves custom viewport dimensions without rewriting them to a preset', async () => {
      const viewportSize = { width: 620, height: 900 }
      const source = new GameProject('owner', 'custom', { viewportSize })
      const loaded = new GameProject()
      await loaded.loadFiles(source.exportFiles())
      expect(loaded.viewportSize).toEqual(viewportSize)
      expect(loaded.stage.getMapSize()).toEqual(viewportSize)
      expect(await toConfig(loaded.exportFiles()[projectConfigFilePath]!)).toMatchObject({ run: viewportSize })
    })
  })

  it('should add sprite after correctly', () => {
    const project = new GameProject()
    const sprite1 = new Sprite('sprite1')
    project.addSprite(sprite1)

    const sprite2 = new Sprite('sprite2')
    project.addSpriteAfter(sprite2, sprite1.id)
    expect(project.sprites.map((s) => s.id)).toEqual([sprite1.id, sprite2.id])

    const sprite3 = new Sprite('sprite3')
    project.addSpriteAfter(sprite3, sprite1.id)
    expect(project.sprites.map((s) => s.id)).toEqual([sprite1.id, sprite3.id, sprite2.id])
  })

  it('should add sound after correctly', () => {
    const project = makeProject()
    const sound1 = project.sounds[0]

    const sound2 = new Sound('sound2', mockFile())
    project.addSoundAfter(sound2, sound1.id)
    expect(project.sounds.map((s) => s.id)).toEqual([sound1.id, sound2.id])

    const sound3 = new Sound('sound3', mockFile())
    project.addSoundAfter(sound3, sound1.id)
    expect(project.sounds.map((s) => s.id)).toEqual([sound1.id, sound3.id, sound2.id])
  })

  it('should manage spriteGens naming, export, and loading', async () => {
    const project = makeProject()
    const emptyNameGen = new SpriteGen(project, { settings: { name: '' } })
    project.addSpriteGen(emptyNameGen)
    expect(emptyNameGen.settings.name).not.toBe('')

    const invalidNameGen = new SpriteGen(project, { settings: { name: 'invalid-name-with-dashes' } })
    project.addSpriteGen(invalidNameGen)
    expect(invalidNameGen.settings.name).toMatch(/^[A-Z][a-zA-Z0-9]*$/)

    const heroGens = [
      new SpriteGen(project, { settings: { name: 'Hero' } }),
      new SpriteGen(project, { settings: { name: 'Hero' } }),
      new SpriteGen(project, { settings: { name: 'Hero' } })
    ]
    heroGens.forEach((gen) => project.addSpriteGen(gen))
    expect(heroGens.map((g) => g.settings.name)).toEqual(['Hero', 'Hero2', 'Hero3'])

    const backdropGen = new BackdropGen({ settings: { name: 'forest' } })
    project.stage.addBackdropGen(backdropGen)

    const allFiles = project.exportFiles()
    expect(Object.keys(allFiles)).toContain('assets/sprite-gens/Hero/index.json')
    expect(Object.keys(allFiles)).toContain('assets/backdrop-gens/forest/index.json')

    const gameFiles = project.exportGameFiles()
    expect(Object.keys(gameFiles)).not.toContain('assets/sprite-gens/Hero/index.json')
    expect(Object.keys(gameFiles)).not.toContain('assets/backdrop-gens/forest/index.json')

    const loaded = new GameProject()
    await loaded.loadFiles(allFiles)
    expect(loaded.spriteGens.map((g) => g.name)).toEqual(expect.arrayContaining(['Hero', 'Hero2', 'Hero3']))
    expect(loaded.stage.backdropGens.map((g) => g.name)).toEqual(['forest'])

    loaded.removeSpriteGen(loaded.spriteGens[0].id)
    expect(loaded.spriteGens.length).toBe(4)
  })

  it('should record and undo/redo generation persistence and atomic adoption in History', async () => {
    const project = makeProject()
    const history = new History(project)
    const initialSpriteCount = project.sprites.length

    const spriteGen = new SpriteGen(project, { settings: { name: 'Hero' } })
    const backdropGen = new BackdropGen({ settings: { name: 'forest' } })
    await history.doAction({ name: { en: 'Generate sprite', zh: '生成精灵' } }, () => {
      project.addSpriteGen(spriteGen)
    })
    await history.doAction({ name: { en: 'Generate backdrop', zh: '生成背景' } }, () => {
      project.stage.addBackdropGen(backdropGen)
    })
    expect(project.spriteGens.map((g) => g.name)).toEqual(['Hero'])
    expect(project.stage.backdropGens.map((g) => g.name)).toEqual(['forest'])

    // Atomic adoption: finish + removeSpriteGen + addSprite in one action
    await history.doAction({ name: { en: 'Add sprite', zh: '添加精灵' } }, async () => {
      const sprite = await spriteGen.finish()
      project.removeSpriteGen(spriteGen.id)
      project.addSprite(sprite)
    })
    expect(project.sprites.length).toBe(initialSpriteCount + 1)
    expect(project.sprites.at(-1)?.name).toBe('Hero')
    expect(project.spriteGens).toHaveLength(0)
    expect(spriteGen.isDisposed).toBe(true)

    // Undo adoption restores the spriteGen and removes the adopted sprite
    await history.undo()
    expect(project.sprites.length).toBe(initialSpriteCount)
    expect(project.spriteGens.map((g) => g.name)).toEqual(['Hero'])
    expect(project.stage.backdropGens.map((g) => g.name)).toEqual(['forest'])

    // Redo adoption restores the adopted sprite and removes the spriteGen again
    await history.redo()
    expect(project.sprites.length).toBe(initialSpriteCount + 1)
    expect(project.spriteGens).toHaveLength(0)

    // Undo adoption + backdropGen + spriteGen removes all persisted gens
    await history.undo()
    await history.undo()
    expect(project.stage.backdropGens).toHaveLength(0)
    await history.undo()
    expect(project.spriteGens).toHaveLength(0)
  })
})
