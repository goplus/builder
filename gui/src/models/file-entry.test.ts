import { describe, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'
import { History } from '@/components/editor/common/history'
import { FS } from './common/fs'
import { fromConfig, fromText, toConfig, toText, type Files } from './common/file'
import * as storage from './common/cloud/file'
import { GameProject } from './game/project'
import { SpriteGen } from './game/gen/sprite-gen'
import { Sound } from './game/sound'
import { Sprite } from './game/sprite'
import { Backdrop } from './game/backdrop'
import { sprite2Asset, sound2Asset, backdrop2Asset } from './game/common/asset'
import { PlaygroundLessonProject } from './playground-lesson/project'

const root = 'assets/sprites/Hero/'
const config = root + 'index.json'
const shared = root + 'art/x.svg'
const action = { name: { en: 'Change', zh: '修改' } }
async function fixture(extra: Files = {}) {
  const fs = new FS()
  const project = new GameProject(fs)
  const files: Files = {
    'assets/index.json': fromConfig('index.json', { zorder: ['Hero'] }),
    'Hero.spx': fromText('Hero.spx', '// hero'),
    [config]: fromConfig('index.json', {
      costumeIndex: 1,
      costumes: [
        { name: 'One', path: 'art/x.svg', private: 1 },
        { name: 'Two', path: 'art/x.svg', private: 2 },
        { name: 'Three', path: 'other.svg' }
      ],
      fAnimations: {
        walk: { frameFrom: 'One', frameTo: 'Two', frameFps: 8, custom: 1 },
        back: { frameFrom: 'Three', frameTo: 'Two', frameFps: 7 }
      }
    }),
    [shared]: fromText('x.svg', 'old'),
    [root + 'other.svg']: fromText('other.svg', 'other'),
    [root + 'README']: fromText('README', 'notes'),
    ...extra
  }
  await project.load({ ...project.export(), files })
  return { fs, project, files, hero: project.sprites[0] }
}

describe('project file ownership', () => {
  it('runs the complete game with legacy defaults, without changing the portable files', async () => {
    const extra = {
      'utils.spx': fromText('utils.spx', '// helper'),
      'assets/data/levels.json': fromConfig('levels.json', [1, 2]),
      'README.md': fromText('README.md', 'notes')
    }
    const { fs, project, files } = await fixture({
      ...extra,
      'index.gmx': fromText('index.gmx', '// stage'),
      'Hero.spx': undefined,
      'assets/index.json': fromConfig('index.json', { zorder: ['Hero'], custom: true })
    })
    project.setThumbnail(fromText('cover.png', 'image'))
    project.setAIDescription('description', 'hash')
    const game = project.exportGame()
    const saved = project.export().files
    for (const [path, file] of Object.entries(extra)) {
      expect(game.files[path]).toBe(file)
      expect(saved[path]).toBe(file)
    }
    for (const path of [
      'builder-meta.json',
      'builder-thumbnail.png',
      'builder-ai-description.md',
      'builder-ai-description.hash'
    ]) {
      expect(fs.get(path)).toBeDefined()
      expect(game.files[path]).toBeUndefined()
    }
    expect(game.files[config]).toBe(files[config])
    expect(game.files['main.spx']).toBe(files['index.gmx'])
    expect(game.files['index.gmx']).toBeUndefined()
    expect(await toText(game.files['Hero.spx']!)).toBe('')
    expect(await toConfig(game.files['assets/index.json']!)).toMatchObject({
      custom: true,
      fontPreferences: ['basic-chinese', 'default']
    })
    expect(game.files['assets/fonts/basic-chinese/font.ttf']).toBeDefined()
    expect(saved['assets/index.json']).toBe(files['assets/index.json'])
    expect(saved['index.gmx']).toBe(files['index.gmx'])
    for (const path of ['main.spx', 'Hero.spx', 'assets/fonts/basic-chinese/font.ttf']) {
      expect(fs.get(path)).toBeUndefined()
    }
    const draft = new SpriteGen(project, { settings: { name: 'Enemy' } })
    project.addSpriteGen(draft)
    expect(project.export().files['assets/sprite-gens/Enemy/index.json']).toBeDefined()
    expect(project.exportGame()).toBe(game)
  })

  it('keeps the active project when a regenerated draft path would replace an unrelated image', async () => {
    const { project, fs, hero } = await fixture()
    const saved = project.export()
    const draft = 'assets/sprite-gens/Enemy/index.json'
    const destination = 'gen/assets/sprites/Enemy/reference_image.png'
    const other = fromText('reference_image.png', 'other')
    const files = {
      ...saved.files,
      [draft]: fromConfig('index.json', { settings: { name: 'Enemy' }, referenceImagePath: 'input.png' }),
      'input.png': fromText('input.png', 'input'),
      [destination]: other
    }
    await expect(project.load({ ...saved, files })).rejects.toThrow(/Conflicting files/)
    expect(files[destination]).toBe(other)
    expect(project.sprites[0]).toBe(hero)
    expect(project.export()).toBe(saved)
    expect(fs.get(draft)).toBeUndefined()
  })

  it('tracks a draft after the editor that created it closes, until the task is removed', async () => {
    const { project, fs } = await fixture()
    const editor = effectScope()
    const draft = new SpriteGen(project, { settings: { name: 'Enemy' } })
    editor.run(() => project.addSpriteGen(draft))
    editor.stop()
    draft.setName('Boss')
    const path = 'assets/sprite-gens/Boss/index.json'
    expect(fs.get('assets/sprite-gens/Enemy/index.json')).toBeUndefined()
    expect(fs.get(path)).toBeDefined()
    expect(project.exportGame().files[path]).toBeUndefined()
    project.removeSpriteGen(draft.id)
    draft.setName('Removed')
    expect(fs.get(path)).toBeUndefined()
    expect(fs.get('assets/sprite-gens/Removed/index.json')).toBeUndefined()
  })

  it('keeps frames used by another animation when deleting exclusive frames', async () => {
    const { hero, fs, files } = await fixture()
    const [, two, three] = hero.getAllCostumes()
    hero.removeAnimation(hero.animations[0].id)
    expect(hero.getAllCostumes()).toEqual([two, three])
    expect(hero.defaultCostume).toBe(two)
    expect(hero.animations[0].costumes).toEqual([three, two])
    expect(fs.get(shared)).toBe(files[shared])
  })
  it('keeps an unclaimed audio file across add, replacement, format change and deletion', async () => {
    const prefix = 'assets/sounds/A/'
    const original = fromText('sound.mp3', 'not ours')
    const { project, fs } = await fixture({ [prefix + 'sound.mp3']: original })
    const sound = new Sound(new FS(), 'A', fromText('a.mp3', 'music'))
    project.addSound(sound)
    expect(fs.get(prefix + 'sound.mp3')).toBe(original)
    expect(fs.get(prefix + 'sound-2.mp3')).toBe(sound.file)
    expect(await toConfig(fs.get(prefix + 'index.json')!)).toMatchObject({ path: 'sound-2.mp3' })
    sound.setFile(fromText('b.wav', 'sound'))
    expect(fs.get(prefix + 'sound-2.mp3')).toBeUndefined()
    expect(fs.get(prefix + 'sound-2.wav')).toBe(sound.file)
    project.removeSound(sound.id)
    expect(fs.get(prefix + 'sound-2.wav')).toBeUndefined()
    expect(fs.get(prefix + 'sound.mp3')).toBe(original)
  })
  it('splits one image, restores sharing on undo and keeps an immutable external sync action', async () => {
    const { project, hero, fs, files } = await fixture()
    const [one, two, three] = hero.getAllCostumes()
    expect(hero.defaultCostume).toBe(two)
    expect(hero.animations[0].costumes[1]).toBe(two)
    expect(hero.animations[1].costumes[0]).toBe(three)
    expect(hero.animations[1].costumes[1]).toBe(two)
    const history = new History(project)
    const snapshot = fs.toFiles()
    const replacement = fromText('y.svg', 'replacement')
    await history.doAction(action, () => one.setImg(replacement))
    expect(fs.get(root + 'art/x-2.svg')).toBe(replacement)
    expect(fs.get(shared)).toBe(files[shared])
    expect(await toConfig(snapshot[config]!)).toMatchObject({
      costumes: [{ path: 'art/x.svg' }, { path: 'art/x.svg' }, {}]
    })
    expect(await toConfig(fs.get(config)!)).toMatchObject({
      costumes: [{ path: 'art/x-2.svg', private: 1 }, { path: 'art/x.svg', private: 2 }, {}]
    })
    await history.undo()
    expect(fs.get(root + 'art/x-2.svg')).toBeUndefined()
    await history.redo()
    expect(fs.get(root + 'art/x-2.svg')).toBe(replacement)
    await history.undo()
    const synced = fromText('x.svg', 'external')
    await history.doAction(action, () => project.load({ ...project.export(), files: { ...files, [shared]: synced } }))
    const first = () => project.sprites[0].getAllCostumes()[0]
    expect(first().img).toBe(synced)
    await history.undo()
    expect(first().img).toBe(files[shared])
    await history.redo()
    first().setImg(replacement)
    expect(fs.get(shared)).toBe(synced)
    expect(fs.get(root + 'art/x-2.svg')).toBe(replacement)
  })
  it('mounts the original instance, separates cloned media and rejects a blocked script before moving files', async () => {
    const note = fromText('Blocked.spx', 'private')
    const { hero, fs, project, files } = await fixture({ 'Blocked.spx': note })
    const copy = hero.clone()
    project.addSprite(copy)
    expect(project.sprites[1]).toBe(copy)
    const [a, b] = copy.getAllCostumes()
    expect(a.image.path).toBe(b.image.path)
    const before = copy.name
    expect(() => copy.setName('Blocked')).toThrow(/Conflicting/)
    expect(copy.name).toBe(before)
    expect(fs.get('Blocked.spx')).toBe(note)
    expect(fs.get(before + '.spx')).toBeDefined()
    a.setImg(fromText('y.svg', 'copy'))
    expect(a.image.path).not.toBe(b.image.path)
    expect(b.img).toBe(files[shared])
    expect(fs.get(shared)).toBe(files[shared])
    copy.removeAnimation(copy.animations[0].id, true)
    expect(a.name).toBe('One')
    expect(copy.getAllCostumes()).toHaveLength(3)
    expect(copy.animations[0].costumes[1]).toBe(b)
    expect(copy.defaultCostume).toBe(b)
  })
  it('persists frame rate and animation order without changing frame order or extension data', async () => {
    const { project, hero } = await fixture()
    hero.animations[0].setDuration(0.31)
    expect(hero.animations[0].duration).toBe(2 / 7)
    hero.moveAnimation(0, 1)
    const snapshot = project.export()
    expect(await toConfig(snapshot.files[config]!)).toMatchObject({
      builder_animationOrder: ['back', 'walk'],
      fAnimations: { walk: { frameFps: 7, custom: 1 } }
    })
    const reopened = new GameProject(new FS())
    await reopened.load(snapshot)
    expect(reopened.sprites[0].animations.map((a) => a.name)).toEqual(['back', 'walk'])
    expect(reopened.sprites[0].animations[1].duration).toBe(2 / 7)
  })
  it('protects both sprites while swapping names via a temporary name, including media and extensions', async () => {
    const { hero, project, fs, files } = await fixture()
    const second = hero.clone()
    second.setName('Friend')
    second.setCode('// friend')
    project.addSprite(second)
    const [first] = second.getAllCostumes()
    first.setImg(fromText('copy.svg', 'copy'))
    expect(() => hero.setName('Friend')).toThrow()
    hero.setName('Temp')
    second.setName('Hero')
    hero.setName('Friend')
    expect(await toText(fs.get('Hero.spx')!)).toBe('// friend')
    expect(await toText(fs.get('Friend.spx')!)).toBe('// hero')
    expect(fs.get('assets/sprites/Friend/art/x.svg')).toBe(files[shared])
    expect(fs.get(root + 'README')).toBe(files[root + 'README'])
    expect(fs.get(root + first.image.path)).toBe(first.img)
    expect(await toConfig(fs.get(config)!)).toMatchObject({ costumes: [{ private: 1 }, { private: 2 }, {}] })
    expect(fs.get('Temp.spx')).toBeUndefined()
  })
  it('keeps a partial batch undoable and rejects an unrelated fixed script when mounting', async () => {
    const note = fromText('Blocked.spx', 'not our code')
    const { project, fs } = await fixture({ 'Blocked.spx': note })
    const history = new History(project)
    const accepted = new Sprite(new FS(), 'Valid')
    const blocked = new Sprite(new FS(), 'Blocked', '// new')
    await expect(
      history.doAction(action, () => {
        project.addSprite(accepted)
        project.addSprite(blocked)
      })
    ).rejects.toThrow(/Conflicting/)
    expect(fs.get('Blocked.spx')).toBe(note)
    expect(fs.get('assets/sprites/Blocked/index.json')).toBeUndefined()
    expect(await toText(blocked.scope.get('../../../Blocked.spx')!)).toBe('// new')
    expect(fs.get('Valid.spx')).toBeDefined()
    await history.undo()
    expect(fs.get('Valid.spx')).toBeUndefined()
    expect(fs.get('Blocked.spx')).toBe(note)
  })
  it('does not rebind an animation to an unrelated same-name sound in another project', async () => {
    const { hero, project } = await fixture()
    const original = new Sound(new FS(), 'Ping', fromText('sound.wav', 'original'))
    project.addSound(original)
    hero.animations[0].setSound(original.id)
    const target = new GameProject(new FS())
    target.addSound(new Sound(new FS(), 'Ping', fromText('sound.wav', 'new')))
    const copy = hero.clone()
    target.addSprite(copy)
    expect(copy.animations[0].sound).toBeNull()
    expect(await toText(target.export().files[config]!)).not.toContain('Ping')
    expect(hero.animations[0].sound).toBe(original.id)
  })
  it('uploads only the asset and its dependencies, preserving sharing without project IDs', async () => {
    const { hero, project } = await fixture()
    const sound = new Sound(new FS(), 'Ping', fromText('music.mp3', 'music'))
    project.addSound(sound)
    hero.animations[0].setSound(sound.id)
    const save = vi.spyOn(storage, 'saveFiles').mockResolvedValue({ fileCollection: {}, fileCollectionHash: 'hash' })
    try {
      await sprite2Asset(hero)
      const [files] = save.mock.calls[0]
      expect(Object.keys(files)).toHaveLength(3)
      const json = await toText(files[config]!)
      expect(json).not.toMatch(/builder_id|builder_assetMetadata|Ping/)
      const { costumes } = JSON.parse(json)
      expect(costumes[0].path).toBe(costumes[1].path)
      expect(files[root + costumes[0].path]).toBe(hero.getAllCostumes()[0].img)
      const imported = await Sprite.loadAll(files, {
        sounds: [],
        includeId: false,
        includeCode: false,
        includeAssetMetadata: false
      })
      expect(imported[0].getAllCostumes()).toHaveLength(3)
      await sound2Asset(sound)
      expect(save.mock.calls[1][0]['assets/sounds/Ping/sound.mp3']).toBe(sound.file)
      const backdrop = new Backdrop(new FS(), 'Sky', fromText('sky.png', 'sky'))
      await backdrop2Asset(backdrop)
      const [backdropFiles] = save.mock.calls[2]
      const path = JSON.parse(await toText(backdropFiles['assets/__backdrop__.json']!)).path
      expect(backdropFiles['assets/' + path]).toBe(backdrop.img)
    } finally {
      save.mockRestore()
    }
  })
  it('isolates the nested game and keeps metadata edits out of the gameplay snapshot', async () => {
    const fs = new FS()
    const lesson = new PlaygroundLessonProject(fs)
    const outer = fromText('main.spx', 'outer')
    const inner = fromText('main.spx', 'inner')
    await lesson.load({
      ...lesson.export(),
      files: {
        'index.json': fromConfig('index.json', {
          project: { type: 'spx', root: 'course/demo' },
          copilotContext: '',
          inEditorPath: ''
        }),
        'main_lesson.gox': fromText('main_lesson.gox', ''),
        'main.spx': outer,
        'course/demo/README': outer,
        'taken/note': inner,
        'course/demo/main.spx': inner,
        'course/demo/assets/index.json': fromConfig('index.json', {})
      }
    })
    const prev = lesson.project.export()
    lesson.project.setDisplayName('Game')
    expect(lesson.project.export().files).toBe(prev.files)
    expect(await toConfig(fs.get('course/demo/builder-meta.json')!)).toMatchObject({ displayName: 'Game' })
    expect(fs.get('main.spx')).toBe(outer)
    expect(lesson.project.export().files['main.spx']).toBe(inner)
    expect(() => lesson.setConfig({ project: { type: 'spx', root: '../escape' } })).toThrow()
    expect(fs.get('course/demo/main.spx')).toBe(inner)
    expect(() => lesson.setConfig({ project: { type: 'spx', root: 'taken' } })).toThrow()
    expect(fs.get('course/demo/README')).toBe(outer)
    lesson.setConfig({ project: { type: 'spx', root: 'relocated' } })
    expect(fs.get('relocated/README')).toBe(outer)
    expect(fs.get('course/demo/README')).toBeUndefined()
    expect(lesson.project.export().files.README).toBe(outer)
    expect(fs.get('relocated/main.spx')).toBe(inner)
    expect(fs.get('taken/note')).toBe(inner)
  })
})
