import { describe, it, expect, vi } from 'vitest'
import * as aigc from '@/apis/aigc'
import { FS } from '../common/fs'
import { History } from '@/components/editor/common/history'
import { cloudFileHelpers, getFiles } from '../common/cloud/file'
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
import { GameProject, projectConfigFilePath, type RawProjectConfig } from './project'
import { FontFamily } from './font'

function mockFile(name = 'mocked') {
  return fromText(name, Math.random() + '')
}

function makeProject() {
  const project = new GameProject(new FS())
  const sound = new Sound(new FS(), 'sound', mockFile())
  project.addSound(sound)

  const backdrop = new Backdrop(new FS(), 'backdrop', mockFile())
  project.stage.addBackdrop(backdrop)
  const widget = new Monitor('monitor', {
    x: 10,
    y: 20,
    label: 'Score',
    variableName: 'score'
  })
  project.stage.addWidget(widget)

  const sprite = new Sprite(new FS(), 'MySprite')
  const costume = new Costume(new FS(), 'default', mockFile())
  sprite.addCostume(costume)
  const animationCostumes = Array.from({ length: 3 }, (_, i) => new Costume(new FS(), `a${i}`, mockFile()))
  const animation = Animation.create('default', animationCostumes)
  sprite.addAnimation(animation)
  project.addSprite(sprite)
  return project
}

describe('Project', () => {
  it('starts with complete metadata and preserves settings across title edits', () => {
    const project = new GameProject(new FS())
    try {
      const initial = project.export()
      expect(initial.metadata).toStrictEqual({
        type: project.type,
        displayName: '',
        description: '',
        instructions: '',
        extraSettings: {},
        thumbnail: null,
        aiDescription: '',
        aiDescriptionHash: ''
      })
      expect(project).toMatchObject(initial.metadata)
      project.setDisplayName('Draft')
      expect(project.export().metadata).toStrictEqual({ ...initial.metadata, displayName: 'Draft' })
      expect(project.export().metadata.extraSettings).toBe(initial.metadata.extraSettings)
    } finally {
      project.dispose()
    }
  })

  it('keeps the existing metadata when loading project files fails', async () => {
    const project = new GameProject(new FS())
    project.setDisplayName('Original')
    try {
      await expect(
        project.load({
          metadata: { ...project.export().metadata, displayName: 'Imported' },
          files: { [projectConfigFilePath]: fromText(projectConfigFilePath, 'invalid JSON') }
        })
      ).rejects.toThrow()
      expect(project.displayName).toBe('Original')
    } finally {
      project.dispose()
    }
  })

  it.each(['png', 'svg'])('preserves empty image names across cloud save and reload (%s)', async (ext) => {
    cloudFileHelpers.setConfig({ baseUrl: 'https://usercontent.example', bucket: 'test' })
    const project = new GameProject(new FS())
    const sprite = new Sprite(new FS(), 'thumbnail')
    const contents = ['blank costume', 'named costume', 'blank backdrop', 'named backdrop', 'animation frame']
    const images = contents.map((content) => fromText(`md5.${ext}`, content))
    sprite.addCostume(new Costume(new FS(), '', images[0]), true)
    sprite.addCostume(new Costume(new FS(), 'costume-', images[1]), true)
    project.stage.addBackdrop(new Backdrop(new FS(), '', images[2]), true)
    project.stage.addBackdrop(new Backdrop(new FS(), 'backdrop-', images[3]), true)
    const animation = new Animation('')
    animation.setCostumes([new Costume(new FS(), '', images[4])], true)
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
      const files = project.export().files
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
      await project.load({ metadata: project.export().metadata, files: getFiles(fileCollection) })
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
    const project = new GameProject(new FS())
    await project.load({ metadata: project.export().metadata, files })

    const exported = project.export().files
    expect(await toConfig(exported[projectConfigFilePath]!)).toMatchObject({ tilemapPath: 'tilemaps/river' })
    expect(exported[mapPath]).toBe(files[mapPath])
    expect(exported[texturePath]).toBe(files[texturePath])

    await project.load({ metadata: project.export().metadata, files: exported })
    expect(project.tilemap?.tilemapPath).toBe('tilemaps/river')
    expect(project.export().files[mapPath]).toBe(files[mapPath])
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
    const project = new GameProject(new FS())
    await project.load({ metadata: project.export().metadata, files })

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
      expect(animation.costumes[0].parent).toBe(sprite)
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
    const exported = project.export().files
    const hash = await hashHelper.hashFiles(exported)
    await project.load({ metadata: project.export().metadata, files: exported })
    assertRestored()
    expect(await hashHelper.hashFiles(project.export().files)).toBe(hash)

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
    const sprite = new Sprite(new FS(), 'not an identifier')
    project.addSpriteAfter(sprite, originalSprite.id, true)
    expect(project.sprites[1]).toBe(sprite)
    expect(sprite.name).toBe('not an identifier')
    expect(sprite.project).toBe(project)
    expect(project.zorder).toEqual([originalSprite.id, sprite.id])

    const costume = new Costume(new FS(), '', mockFile())
    originalSprite.addCostumeAfter(costume, originalSprite.costumes[0].id, true)
    expect(originalSprite.costumes[1]).toBe(costume)
    expect(costume.name).toBe('')
    expect(costume.parent).toBe(originalSprite)

    const animation = new Animation('')
    originalSprite.addAnimationAfter(animation, originalSprite.animations[0].id, true)
    expect(originalSprite.animations[1]).toBe(animation)
    expect(animation.name).toBe('')
    expect(animation.sprite).toBe(originalSprite)

    const sound = new Sound(new FS(), '', mockFile())
    project.addSoundAfter(sound, project.sounds[0].id, true)
    expect(project.sounds[1]).toBe(sound)
    expect(sound.name).toBe('')
    expect(sound._project).toBe(project)

    const stage = project.stage
    const backdrop = new Backdrop(new FS(), '', mockFile())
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
    expect(stage.buildConfig().widgets?.map((w) => w.name)).toEqual(['monitor', ''])
  })

  it('should still correct names when interactively adding assets', () => {
    const project = new GameProject(new FS())
    const sprite = new Sprite(new FS(), 'not an identifier')
    project.addSprite(sprite)
    expect(sprite.name).toBe('NotAnIdentifier')
    const costume = new Costume(new FS(), '', mockFile())
    sprite.addCostume(costume)
    expect(costume.name).toBe('costume1')
    const duplicate = new Costume(new FS(), 'costume1', mockFile())
    sprite.addCostumeAfter(duplicate, costume.id)
    expect(duplicate.name).toBe('costume2')
    const animation = new Animation('')
    sprite.addAnimation(animation)
    expect(animation.name).toBe('animation1')
    const sound = new Sound(new FS(), '', mockFile())
    project.addSound(sound)
    expect(sound.name).toBe('sound1')
    const backdrop = new Backdrop(new FS(), '', mockFile())
    project.stage.addBackdrop(backdrop)
    expect(backdrop.name).toBe('backdrop1')
    const widget = new Monitor('', { variableName: 'score' })
    project.stage.addWidget(widget)
    expect(widget.name).toBe('widget1')
  })

  it('preserves animation sound across export and load', async () => {
    const project = makeProject()
    const sprite = project.sprites[0]
    const animation = sprite.animations[0]
    animation.setSound(project.sounds[0].id)

    await project.load(project.export())
    expect(project.sprites[0].animations[0].sound).toBe(project.sounds[0].id)
  })

  it('should preserve order for sprites & sounds however files are sorted', async () => {
    const project = makeProject()

    project.sprites[0].setName('MySprite1')
    const sprite3 = new Sprite(new FS(), 'MySprite3')
    project.addSprite(sprite3)
    const sprite2 = new Sprite(new FS(), 'MySprite2')
    project.addSprite(sprite2)

    project.sounds[0].setName('sound1')
    const sound3 = new Sound(new FS(), 'sound3', mockFile())
    project.addSound(sound3)
    const sound2 = new Sound(new FS(), 'sound2', mockFile())
    project.addSound(sound2)

    const files = project.export().files

    const reversedFiles = Object.keys(files)
      .reverse()
      .reduce<Files>((acc, key) => {
        acc[key] = files[key]
        return acc
      }, {})
    await project.load({ metadata: project.export().metadata, files: reversedFiles })
    expect(project.sprites.map((s) => s.name)).toEqual(['MySprite1', 'MySprite3', 'MySprite2'])
    expect(project.sounds.map((s) => s.name)).toEqual(['sound1', 'sound3', 'sound2'])

    const shuffledFiles = Object.keys(files)
      .sort(() => Math.random() - 0.5)
      .reduce<Files>((acc, key) => {
        acc[key] = files[key]
        return acc
      }, {})
    await project.load({ metadata: project.export().metadata, files: shuffledFiles })
    expect(project.sprites.map((s) => s.name)).toEqual(['MySprite1', 'MySprite3', 'MySprite2'])
    expect(project.sounds.map((s) => s.name)).toEqual(['sound1', 'sound3', 'sound2'])
  })

  it('should preserve information after export & load', async () => {
    const project = makeProject()
    const files = project.export().files
    const hash = await hashHelper.hashFiles(files)
    await project.load({ metadata: project.export().metadata, files })
    const files2 = project.export().files
    const hash2 = await hashHelper.hashFiles(files2)
    expect(hash).toBe(hash2)
  })

  it('keeps the destination key when loading another project', async () => {
    const project = new GameProject(new FS(), 'project:42')
    const source = makeProject()
    expect(source.key).toBeNull()
    await project.load(source.export())
    expect(project.key).toBe('project:42')
  })

  it('preserves project and monitor font preferences and bundled font files', async () => {
    const project = new GameProject(new FS())
    project.setFontPreferences(['basic-chinese', 'default'])
    const fontFiles = {
      'basic-chinese': fromText('basic-chinese.otf', 'project font'),
      'monitor-only': fromText('monitor.otf', 'monitor font')
    }
    for (const [name, file] of Object.entries(fontFiles)) {
      project.addFont(new FontFamily(new FS(), name, file))
    }
    const fontPreferences = ['Unknown Family', 'monitor-only', 'default']
    project.stage.addWidget(new Monitor('score', { variableName: 'score', fontPreferences }))
    project.stage.addWidget(new Monitor('empty', { variableName: 'empty', fontPreferences: [] }))
    project.stage.addWidget(new Monitor('inherited', { variableName: 'inherited' }))

    const files = project.export().files
    const config = await toConfig(files[projectConfigFilePath]!)
    expect(config).toMatchObject({ fontPreferences: ['basic-chinese', 'default'] })
    const loaded = new GameProject(new FS())
    await loaded.load({ metadata: loaded.export().metadata, files })

    expect(loaded.fontPreferences).toEqual(['basic-chinese', 'default'])
    expect(loaded.fonts.map((font) => font.name)).toEqual(['basic-chinese', 'monitor-only'])
    expect(loaded.stage.widgets.map((monitor) => monitor.fontPreferences)).toEqual([fontPreferences, [], null])
    const reexported = loaded.export().files
    expect(await toConfig(reexported[projectConfigFilePath]!)).toEqual(config)
    for (const [name, file] of Object.entries(fontFiles)) {
      expect(await reexported[`assets/fonts/${name}/font.otf`]!.arrayBuffer()).toEqual(await file.arrayBuffer())
    }
  })

  it('should reject duplicate font names', () => {
    const project = new GameProject(new FS())
    project.addFont(new FontFamily(new FS(), 'custom', mockFile('font-1.otf')))

    expect(() => project.addFont(new FontFamily(new FS(), 'custom', mockFile('font-2.otf')))).toThrow(
      'font custom already exists'
    )
  })

  it('exports the same snapshot synchronously without generating an AI description', () => {
    const project = new GameProject(new FS())
    const generate = vi.spyOn(aigc, 'generateProjectDescription').mockResolvedValue('AI')
    try {
      project.stage.setCode('var player ai.Player')
      const exported = project.export()
      expect(project.export()).toBe(exported)
      expect(exported.metadata.aiDescription).toBe('')
      expect(generate).not.toHaveBeenCalled()
    } finally {
      generate.mockRestore()
      project.dispose()
    }
  })

  it('should move sprites correctly', async () => {
    const project = new GameProject(new FS())
    const sprite1 = new Sprite(new FS(), 'sprite1')
    const sprite2 = new Sprite(new FS(), 'sprite2')
    const sprite3 = new Sprite(new FS(), 'sprite3')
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
    const project = new GameProject(new FS())
    const sound1 = new Sound(new FS(), 'sound1', mockFile())
    const sound2 = new Sound(new FS(), 'sound2', mockFile())
    const sound3 = new Sound(new FS(), 'sound3', mockFile())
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
    const project = new GameProject(new FS())
    const stage = project.stage
    const viewport = project.viewportSize

    async function reloadProjectConfig() {
      const exports = project.export().files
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

  it('should add sprite after correctly', () => {
    const project = new GameProject(new FS())
    const sprite1 = new Sprite(new FS(), 'sprite1')
    project.addSprite(sprite1)

    const sprite2 = new Sprite(new FS(), 'sprite2')
    project.addSpriteAfter(sprite2, sprite1.id)
    expect(project.sprites.map((s) => s.id)).toEqual([sprite1.id, sprite2.id])

    const sprite3 = new Sprite(new FS(), 'sprite3')
    project.addSpriteAfter(sprite3, sprite1.id)
    expect(project.sprites.map((s) => s.id)).toEqual([sprite1.id, sprite3.id, sprite2.id])
  })

  it('should add sound after correctly', () => {
    const project = makeProject()
    const sound1 = project.sounds[0]

    const sound2 = new Sound(new FS(), 'sound2', mockFile())
    project.addSoundAfter(sound2, sound1.id)
    expect(project.sounds.map((s) => s.id)).toEqual([sound1.id, sound2.id])

    const sound3 = new Sound(new FS(), 'sound3', mockFile())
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

    const game = project.exportGame()
    const heroGens = [
      new SpriteGen(project, { settings: { name: 'Hero' } }),
      new SpriteGen(project, { settings: { name: 'Hero' } }),
      new SpriteGen(project, { settings: { name: 'Hero' } })
    ]
    heroGens.forEach((gen) => project.addSpriteGen(gen))
    expect(heroGens.map((g) => g.settings.name)).toEqual(['Hero', 'Hero2', 'Hero3'])

    const backdropGen = new BackdropGen({ settings: { name: 'forest' } })
    project.stage.addBackdropGen(backdropGen)

    const allFiles = project.export().files
    expect(Object.keys(allFiles)).toContain('assets/sprite-gens/Hero/index.json')
    expect(Object.keys(allFiles)).toContain('assets/backdrop-gens/forest/index.json')

    expect(project.exportGame()).toBe(game)
    const gameFiles = project.exportGame().files
    expect(Object.keys(gameFiles)).not.toContain('assets/sprite-gens/Hero/index.json')
    expect(Object.keys(gameFiles)).not.toContain('assets/backdrop-gens/forest/index.json')

    const loaded = new GameProject(new FS())
    await loaded.load({ metadata: loaded.export().metadata, files: allFiles })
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
