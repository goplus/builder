import { globSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, sep } from 'node:path'
import { Ajv2020 } from 'ajv/dist/2020'
import { describe, expect, it } from 'vitest'
import cases from '@xbuilder/project-spec/tests/cases.json'
import { game, guided, playground } from '@xbuilder/project-spec/tests/roundtrip.json'
import { ProjectType } from '@/apis/project'
import { filename, resolve } from '@/utils/path'
import { unzip } from '@/utils/zip'
import { fromConfig, fromText, toConfig, toText, type Files } from './common/file'
import { xbpHelpers } from './common/xbp'
import { GameProject } from './game/project'
import { Monitor } from './game/widget/monitor'
import { GuidedCourseProject } from './guided-course/project'
import { PlaygroundCourseProject } from './playground-course/project'

const ajv = new Ajv2020()
const root = dirname(createRequire(import.meta.url).resolve('@xbuilder/project-spec/package.json'))
for (const path of globSync('*/*.schema.json', { cwd: root })) {
  const schema = JSON.parse(readFileSync(`${root}/${path}`, 'utf8'))
  ajv.addSchema(schema, path.split(sep).join('/').replace('.schema.json', ''))
}

function check(schema: string, value: unknown, valid = true) {
  const result = ajv.validate(schema, value)
  expect(result, ajv.errorsText()).toBe(valid)
}

function gameFiles(prefix: string): Files {
  return {
    [prefix + 'assets/index.json']: fromConfig('index.json', game.stage),
    [prefix + 'assets/sprites/Hero/index.json']: fromConfig('index.json', game.sprite)
  }
}

async function checkGame(files: Files, prefix: string) {
  const stage = await toConfig(files[prefix + 'assets/index.json']!)
  check('game/index', stage)
  expect(stage).toMatchObject(game.stage)
  const sprite = await toConfig(files[prefix + 'assets/sprites/Hero/index.json']!)
  check('game/sprite', sprite)
  expect(sprite).toMatchObject(game.expectedSprite)
  check('game/sprite', { ...game.expectedSprite, x: 'bad' }, false)
  check('game/sprite', { ...game.expectedSprite, builder_id: 1 }, false)
}

describe('Project specification', () => {
  it.each(cases)('checks $schema case %#', ({ schema, value, valid }) => check(schema, value, valid))

  it('exports a legacy monitor as a complete SPX and Game widget', () => {
    const monitor = Monitor.load({ type: 'monitor', name: 'Score', mode: 1, val: 'getVar:score' })
    const record = monitor.export()
    expect(record).toMatchObject({ x: 0, y: 0, visible: false, label: '', target: '', val: 'score' })
    const stage = { ...game.exampleStage, zorder: ['Hero', record] }
    check('spx/index', stage)
    check('game/index', stage)
    monitor.dispose()
  })

  it('writes a Guided XBP with portable metadata', async () => {
    const project = new GuidedCourseProject()
    await project.loadFiles({
      'index.json': fromConfig('index.json', guided.config),
      'prompt.md': fromText('prompt.md', guided.prompt)
    })
    project.setMetadata({ owner: 'alice', name: 'my-lesson', displayName: 'First steps' })
    const archive = await xbpHelpers.save(await project.export())
    const files = await unzip(new Uint8Array(await archive.arrayBuffer()))
    const metadata = JSON.parse(new TextDecoder().decode(files['builder-meta.json']))
    check('storage/builder-meta', metadata)
    expect(metadata.displayName).toBe('First steps')
    expect(metadata).not.toHaveProperty('owner')
    expect(metadata).not.toHaveProperty('name')
    const decoded = await xbpHelpers.load(archive)
    expect(decoded.metadata.type).toBe(ProjectType.GuidedCourse)
    check('guided-lesson/index', await toConfig(decoded.files['index.json']!))
    const reopened = new GuidedCourseProject()
    await reopened.load(decoded)
    expect(reopened.prompt).toBe(guided.prompt)
    expect(reopened.entrypoint).toBe(guided.config.entrypoint)
    project.dispose()
    reopened.dispose()
  })

  it('normalizes a standalone game after an edit', async () => {
    const project = new GameProject()
    await project.loadFiles(gameFiles(''))
    project.sprites[0].setX(game.editX)
    await checkGame(project.exportFiles(), '')
    project.dispose()
  })

  it('updates the animation reference when renaming a sound', async () => {
    const project = new GameProject()
    const { animation } = game
    await project.loadFiles({
      ...gameFiles(''),
      'assets/sprites/Hero/index.json': fromConfig('index.json', { ...game.sprite, ...animation.sprite }),
      'assets/sprites/Hero/frame.svg': fromText('frame.svg', '<svg/>'),
      'assets/sounds/boing/index.json': fromConfig('index.json', animation.sound),
      ['assets/sounds/boing/' + animation.sound.path]: fromText(animation.sound.path, 'bytes')
    })
    expect(project.sounds[0]).toMatchObject({ name: 'boing', id: animation.sound.builder_id })
    project.sounds[0].setName(animation.renameTo)
    const files = project.exportFiles()
    const sprite = (await toConfig(files['assets/sprites/Hero/index.json']!)) as typeof animation.sprite
    check('game/sprite', sprite)
    const [costume] = sprite.costumes
    expect(sprite.costumes).toHaveLength(1)
    expect(costume.builder_id).toBe(animation.sprite.costumes[0].builder_id)
    expect(sprite).toMatchObject({
      fAnimations: { jump: { ...animation.expected, frameFrom: costume.name, frameTo: costume.name } }
    })
    const sound = await toConfig(files[`assets/sounds/${animation.renameTo}/index.json`]!)
    check('game/sound', sound)
    expect(sound).toMatchObject({ builder_id: animation.sound.builder_id })
    project.dispose()
  })

  it('keeps the embedded Game Project metadata separate in a lesson XBP', async () => {
    const prefix = playground.config.project.root + '/'
    const path = prefix + 'builder-meta.json'
    const archive = await xbpHelpers.save({
      metadata: { type: ProjectType.PlaygroundCourse, displayName: 'Lesson' },
      files: {
        'index.json': fromConfig('index.json', playground.config),
        'main_course.gox': fromText('main_course.gox', playground.code),
        ...gameFiles(prefix),
        [path]: fromConfig('builder-meta.json', playground.embeddedMetadata)
      }
    })
    const { metadata, files } = await xbpHelpers.load(archive)
    expect(metadata).toMatchObject({ type: ProjectType.PlaygroundCourse, displayName: 'Lesson' })
    expect(metadata.extraSettings).toBeUndefined()
    const embedded = await toConfig(files[path]!)
    check('storage/builder-meta', embedded)
    expect(embedded).toEqual(playground.embeddedMetadata)
  })

  it('preserves the lesson source, video dimensions and embedded game edit', async () => {
    const project = new PlaygroundCourseProject()
    const prefix = playground.config.project.root + '/'
    await project.loadFiles({
      'index.json': fromConfig('index.json', playground.config),
      'main_course.gox': fromText('main_course.gox', playground.code),
      'assets/videos/intro/index.json': fromConfig('index.json', playground.video),
      ['assets/videos/intro/' + playground.video.path]: fromText(filename(playground.video.path), 'bytes'),
      ...gameFiles(prefix),
      [prefix + 'builder-meta.json']: fromConfig('builder-meta.json', playground.embeddedMetadata)
    })
    project.project.sprites[0].setX(game.editX)
    const decoded = await xbpHelpers.load(await xbpHelpers.save(await project.export()))
    check('storage/builder-meta', decoded.metadata)
    expect(decoded.metadata.type).toBe(ProjectType.PlaygroundCourse)
    const { files } = decoded
    check('playground-lesson/index', await toConfig(files['index.json']!))
    const video = (await toConfig(files['assets/videos/intro/index.json']!)) as typeof playground.video
    check('playground-lesson/video', video)
    expect(video).toMatchObject({
      builder_id: playground.video.builder_id,
      width: playground.video.width,
      height: playground.video.height
    })
    expect(await toText(files[resolve('assets/videos/intro', video.path)]!)).toBe('bytes')
    await checkGame(files, prefix)
    const reopened = new PlaygroundCourseProject()
    await reopened.load(decoded)
    expect(reopened.project.sprites[0].x).toBe(game.editX)
    expect(reopened.videos[0]).toMatchObject({ name: 'intro', id: playground.video.builder_id })
    expect(reopened.courseCode).toBe(playground.code)
    project.dispose()
    reopened.dispose()
  })
})
