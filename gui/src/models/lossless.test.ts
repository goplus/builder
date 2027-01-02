import { describe, expect, it, vi } from 'vitest'
import { FS } from './common/fs'
import { History } from '@/components/editor/common/history'
import { File, fromConfig, fromText, toConfig, toText, type Files } from './common/file'
import { fromPortableLayout, toPortableLayout } from './common/portable-layout'
import { xbpHelpers } from './common/xbp'
import { GameProject } from './game/project'
import { GuidedLessonProject } from './guided-lesson/project'
import { PlaygroundLessonProject } from './playground-lesson/project'

const stage = 'assets/index.json'
const root = 'assets/sprites/Stone8/'
const sprite = root + 'index.json'
const original = {
  x: 10,
  y: 20,
  visible: true,
  private: { extra: 'keep' },
  costumes: [
    { name: 'First', path: 'art/one.svg', bitmapResolution: 1, private: 'one' },
    { name: 'Second', path: 'two.svg', private: 'two' }
  ]
}
const expanded = JSON.stringify(original, null, 2).replaceAll('\n', '\r\n') + '\r\n'
function game(): Files {
  return {
    [stage]: fromText('index.json', '{"zorder":["Stone8"],"map":{"width":480,"height":360,"private":1}}\n'),
    [sprite]: fromText('index.json', expanded),
    [root + 'art/one.svg']: fromText('one.svg', '<svg/>'),
    [root + 'two.svg']: fromText('two.svg', '<svg/>'),
    [root + 'README.md']: fromText('README.md', 'notes')
  }
}

function expectSame(actual: Files, expected: Files) {
  expect(Object.keys(actual).sort()).toEqual(Object.keys(expected).sort())
  for (const path of Object.keys(expected)) expect(actual[path], path).toBe(expected[path])
}

describe('lossless editing', () => {
  it('writes just the changed coordinate and restores the original files on revert or undo', async () => {
    const project = new GameProject(new FS())
    const files = game()
    await project.load({ metadata: project.export().metadata, files })
    expectSame(project.export().files, files)
    const stone = project.sprites[0]
    const costumeId = stone.costumes[0].id
    stone.setX(11)
    const changed = project.export().files
    expectSame(changed, { ...files, [sprite]: changed[sprite] })
    expect(await toText(changed[sprite]!)).toBe(expanded.replace('"x": 10', '"x": 11'))
    stone.setX(10)
    expectSame(project.export().files, files)
    const history = new History(project)
    await history.doAction({ name: { en: 'Move', zh: '移动' } }, () => stone.setX(14))
    await history.undo()
    expectSame(project.export().files, files)
    expect(project.sprites[0].id).toBe(stone.id)
    expect(project.sprites[0].costumes[0].id).toBe(costumeId)
    await history.redo()
    expect(project.sprites[0].x).toBe(14)
    expect(project.sprites[0].id).toBe(stone.id)
    expect(project.sprites[0].costumes[0].id).toBe(costumeId)
    project.dispose()
  })
  it('keeps extensions on their objects across edits, renames, reordering and deletion', async () => {
    const project = new GameProject(new FS())
    const files = game()
    await project.load({ metadata: project.export().metadata, files })
    const stone = project.sprites[0]
    const [first, second] = stone.costumes
    first.setPivot({ x: 5, y: 0 })
    first.setName('Rock')
    stone.moveCostume(0, 1)
    const changed = project.export().files
    expect(await toConfig(changed[sprite]!)).toEqual({
      ...original,
      costumeIndex: 1,
      costumes: [original.costumes[1], { ...original.costumes[0], x: 5, name: 'Rock' }]
    })
    stone.removeCostume(second.id)
    stone.setName('Rock')
    const renamed = project.export().files
    expect(renamed[root + 'README.md']).toBe(files[root + 'README.md'])
    expect(renamed['assets/sprites/Rock/art/one.svg']).toBe(first.img)
    expect(renamed['assets/sprites/Rock/two.svg']).toBeUndefined()
    expect(await toConfig(renamed['assets/sprites/Rock/index.json']!)).toMatchObject({
      costumes: [{ name: 'Rock', private: 'one' }]
    })
    project.dispose()
  })
  it('preserves unmodeled fields and supporting files in Guided lessons', async () => {
    const project = new GuidedLessonProject(new FS())
    const files = {
      'index.json': fromText('index.json', '{"entrypoint":"/","private":true}\n'),
      'prompt.md': fromText('prompt.md', 'hello'),
      'README.md': fromText('README.md', 'notes')
    }
    await project.load({ metadata: project.export().metadata, files })
    expectSame(project.export().files, files)
    const updated = { ...files, 'index.json': fromText('index.json', '{"entrypoint":"/","private":2}\n') }
    await project.load({ metadata: project.export().metadata, files: updated })
    expectSame(project.export().files, updated)
    project.setEntrypoint('/new')
    expect(await toConfig(project.export().files['index.json']!)).toEqual({ entrypoint: '/new', private: 2 })
    project.dispose()
  })
  it('replaces one image while keeping the original lazy video and embedded project', async () => {
    const load = vi.fn(async () => new ArrayBuffer(0))
    const project = new PlaygroundLessonProject(new FS())
    const image = 'assets/images/Cover/art.svg'
    const files: Files = {
      'index.json': fromConfig('index.json', {
        project: { root: 'exercise', type: 'spx', custom: 1 },
        copilotContext: '',
        inEditorPath: ''
      }),
      'main_lesson.gox': fromText('main_lesson.gox', ''),
      'exercise/assets/index.json': fromConfig('index.json', {}),
      'exercise/builder-meta.json': fromConfig('builder-meta.json', { type: 'game' }),
      'assets/images/Cover/index.json': fromConfig('index.json', { path: 'art.svg', custom: true }),
      [image]: fromText('art.svg', 'original'),
      'assets/videos/Intro/index.json': fromConfig('index.json', { path: 'film.mp4', private: 2 }),
      'assets/videos/Intro/film.mp4': new File('film.mp4', load)
    }
    await project.load({ metadata: project.export().metadata, files })
    files['assets/videos/Intro/film.mp4']!.meta.videoSize = { width: 640, height: 360 }
    expectSame(project.export().files, files)
    const replacement = fromText('new.svg', 'changed')
    project.images[0].setFile(replacement)
    expectSame(project.export().files, { ...files, [image]: replacement })
    project.videos[0].setDimensions(640, 360)
    expect(await toConfig(project.export().files['assets/videos/Intro/index.json']!)).toEqual({
      path: 'film.mp4',
      private: 2,
      width: 640,
      height: 360
    })
    expect(load).not.toHaveBeenCalled()
    project.dispose()
  })
})

describe('portable files', () => {
  it('keeps metadata, AI files and thumbnails independent for both project roots', async () => {
    const input: Files = {
      'builder-meta.json': fromText('builder-meta.json', '{"type":"playground-lesson","private":true}\n'),
      'builder-thumbnail.jpeg': fromText('cover.jpeg', 'outer'),
      'builder-ai-description.md': fromText('description.md', ''),
      'index.json': fromConfig('index.json', {
        project: { type: 'spx', root: 'exercise', private: 2 },
        copilotContext: '',
        inEditorPath: ''
      }),
      'main_lesson.gox': fromText('main_lesson.gox', ''),
      'exercise/builder-meta.json': fromText('builder-meta.json', '{"type":"game","displayName":"Test","private":1}'),
      'exercise/builder-thumbnail.png': fromText('thumb.png', 'inner'),
      'exercise/builder-ai-description.md': fromText('description.md', 'game'),
      'exercise/assets/index.json': fromConfig('index.json', {}),
      'README.md': fromText('README.md', 'notes')
    }
    const p = new PlaygroundLessonProject(new FS())
    await p.load(await fromPortableLayout(input))
    expectSame(toPortableLayout(p.export()), input)
    p.project.setDisplayName('New title')
    const changed = toPortableLayout(p.export())
    const inner = 'exercise/builder-meta.json'
    expectSame(changed, { ...input, [inner]: changed[inner] })
    expect(await toConfig(changed[inner]!)).toEqual({ type: 'game', displayName: 'New title', private: 1 })
    const restored = new PlaygroundLessonProject(new FS())
    await restored.load(await xbpHelpers.load(await xbpHelpers.save(p.export())))
    expect(restored.project.displayName).toBe('New title')
    const reopened = toPortableLayout(restored.export())
    expect(Object.keys(reopened).sort()).toEqual(Object.keys(changed).sort())
    for (const [path, file] of Object.entries(changed))
      expect(await toText(reopened[path]!), path).toBe(await toText(file!))
    p.dispose()
    restored.dispose()
  })

  it('restores the absence of legacy embedded metadata on undo', async () => {
    const lesson = new PlaygroundLessonProject(new FS())
    const path = 'project/builder-meta.json'
    const files = { ...lesson.export().files }
    delete files[path]
    await lesson.load({ metadata: lesson.export().metadata, files })
    expect(lesson.export().files[path]).toBeUndefined()
    const history = new History(lesson)
    await history.doAction({ name: { en: 'Rename', zh: '重命名' } }, () => lesson.project.setDisplayName('New title'))
    expect(await toConfig(lesson.export().files[path]!)).toMatchObject({ type: 'game', displayName: 'New title' })
    await history.undo()
    expect(lesson.export().files[path]).toBeUndefined()
    await history.redo()
    expect(lesson.project.displayName).toBe('New title')
    history.dispose()
    lesson.dispose()
  })

  it('keeps an unknown number verbatim and blocks an edit that would round it', async () => {
    const project = new GameProject(new FS())
    const files = { ...game(), [sprite]: fromText('index.json', '{"private":9007199254740993,"x":0,"costumes":[]}') }
    await project.load({ metadata: project.export().metadata, files })
    expectSame(project.export().files, files)
    project.sprites[0].setX(3)
    expect(() => project.export().files).toThrow('numeric precision')
    project.dispose()
  })

  it('does not assign IDs to survivors of a deletion when there is no explicit order', async () => {
    const project = new GameProject(new FS())
    const files = game()
    await project.load({
      metadata: project.export().metadata,
      files: { ...files, 'assets/sprites/Other/index.json': fromConfig('index.json', { costumes: [] }) }
    })
    project.removeSprite(project.sprites[1].id)
    expectSame(project.export().files, files)
    project.dispose()
  })

  it('persists missing IDs only when the ordering refers to them', async () => {
    const project = new GameProject(new FS())
    const other = 'assets/sprites/Other/index.json'
    const files = { ...game(), [other]: fromConfig('index.json', { costumes: [], extra: 'other' }) }
    await project.load({ metadata: project.export().metadata, files })
    project.moveSprite(0, 1)
    const output = project.export().files
    const order = project.sprites.map((s) => s.id)
    expect(await toConfig(output[stage]!)).toEqual({
      map: { width: 480, height: 360, private: 1 },
      zorder: ['Stone8'],
      builder_spriteOrder: order
    })
    expect(await toConfig(output[other]!)).toEqual({ costumes: [], extra: 'other', builder_id: order[0] })
    await project.load({ metadata: project.export().metadata, files: output })
    expect(project.sprites.map((s) => s.name)).toEqual(['Other', 'Stone8'])
    project.dispose()
  })

  it('preserves a frame name and nested extensions when changing a sound reference', async () => {
    const project = new GameProject(new FS())
    const animation = {
      frameFrom: 'up',
      frameTo: 'up',
      frameFps: 8,
      onStart: { play: 'boing', private: true },
      extra: 42
    }
    const frame = { name: 'up', path: 'frame.svg', custom: true }
    const files = {
      [stage]: fromConfig('index.json', { zorder: ['Stone8'] }),
      [sprite]: fromConfig('index.json', { costumes: [frame], fAnimations: { jump: animation } }),
      [root + 'frame.svg']: fromText('frame.svg', 'svg'),
      'assets/sounds/boing/index.json': fromConfig('index.json', { path: 'spring.wav', private: 'hi' }),
      'assets/sounds/boing/spring.wav': fromText('spring.wav', 'sound')
    }
    await project.load({ metadata: project.export().metadata, files })
    project.sounds[0].setName('bounce')
    const output = project.export().files
    expect(await toConfig(output[sprite]!)).toEqual({
      costumes: [frame],
      fAnimations: { jump: { ...animation, onStart: { play: 'bounce', private: true } } }
    })
    expect(output['assets/sounds/bounce/index.json']).toBe(files['assets/sounds/boing/index.json'])
    await project.load({ metadata: project.export().metadata, files: output })
    expect(project.sprites[0].animations[0].sound).toBe(project.sounds[0].id)
    project.dispose()
  })

  it('keeps unrelated files and moves renamed sprite media to a free path', async () => {
    const project = new GameProject(new FS())
    await project.load({
      metadata: project.export().metadata,
      files: { ...game(), 'assets/sprites/Rock/art/one.svg': fromText('one.svg', 'other') }
    })
    project.sprites[0].setName('Rock')
    const output = project.export().files
    expect(await toText(output['assets/sprites/Rock/art/one.svg']!)).toBe('other')
    expect(await toText(output['assets/sprites/Rock/art/one-2.svg']!)).toBe('<svg/>')
    expect(await toConfig(output['assets/sprites/Rock/index.json']!)).toMatchObject({
      costumes: [{ path: 'art/one-2.svg' }, { path: 'two.svg' }]
    })
    project.dispose()
  })
})
