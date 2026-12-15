import { globSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, sep } from 'node:path'
import { Ajv2020 } from 'ajv/dist/2020'
import { describe, expect, it } from 'vitest'
import cases from '@xbuilder/project-spec/tests/cases.json'
import { game, guided, playground } from '@xbuilder/project-spec/tests/roundtrip.json'
import { ProjectType } from '@/apis/project'
import { unzip } from '@/utils/zip'
import { fromConfig, fromText, toConfig, type Files } from './common/file'
import { xbpHelpers } from './common/xbp'
import { GameProject } from './game/project'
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
  expect(stage).toEqual(game.expectedStage)
  const sprite = await toConfig(files[prefix + 'assets/sprites/Hero/index.json']!)
  check('game/sprite', sprite)
  expect(sprite).toEqual(game.expectedSprite)
  check('game/sprite', { ...game.expectedSprite, x: 'bad' }, false)
  check('game/sprite', { ...game.expectedSprite, builder_id: 1 }, false)
}

describe('Project specification', () => {
  it.each(cases)('checks $schema case %#', ({ schema, value, valid }) => check(schema, value, valid))

  it('writes a Guided XBP with portable metadata', async () => {
    const project = new GuidedCourseProject()
    await project.loadFiles({
      'index.json': fromConfig('index.json', guided.config),
      'prompt.md': fromText('prompt.md', guided.prompt)
    })
    const archive = await xbpHelpers.save(await project.export())
    const files = await unzip(new Uint8Array(await archive.arrayBuffer()))
    check('project/metadata', JSON.parse(new TextDecoder().decode(files['builder-meta.json'])))
    const decoded = await xbpHelpers.load(archive)
    expect(decoded.metadata.type).toBe(ProjectType.GuidedCourse)
    check('guided-course/index', await toConfig(decoded.files['index.json']!))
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
      'assets/sounds/jump/index.json': fromConfig('index.json', animation.sound),
      'assets/sounds/jump/jump.wav': fromText('jump.wav', 'bytes')
    })
    project.sounds[0].setName(animation.renameTo)
    const files = project.exportFiles()
    const sprite = await toConfig(files['assets/sprites/Hero/index.json']!)
    check('game/sprite', sprite)
    expect(sprite).toMatchObject({ fAnimations: { jump: animation.expected } })
    const sound = await toConfig(files[`assets/sounds/${animation.renameTo}/index.json`]!)
    check('game/sound', sound)
    expect(sound).toMatchObject({ builder_id: animation.sound.builder_id })
    project.dispose()
  })

  it('round-trips embedded game content and drops invalid video dimensions', async () => {
    const project = new PlaygroundCourseProject()
    const prefix = playground.config.project.root + '/'
    await project.loadFiles({
      'index.json': fromConfig('index.json', playground.config),
      'main_course.gox': fromText('main_course.gox', playground.code),
      'assets/videos/intro/index.json': fromConfig('index.json', playground.video),
      'assets/videos/intro/original.mp4': fromText('original.mp4', 'bytes'),
      ...gameFiles(prefix)
    })
    project.project.sprites[0].setX(game.editX)
    const decoded = await xbpHelpers.load(await xbpHelpers.save(await project.export()))
    expect(decoded.metadata.type).toBe(ProjectType.PlaygroundCourse)
    const { files } = decoded
    check('playground-course/index', await toConfig(files['index.json']!))
    const video = await toConfig(files['assets/videos/intro/index.json']!)
    check('playground-course/video', video)
    expect(video).toEqual(playground.expectedVideo)
    expect(files[prefix + 'builder-meta.json']).toBeUndefined()
    await checkGame(files, prefix)
    const reopened = new PlaygroundCourseProject()
    await reopened.load(decoded)
    expect(reopened.project.sprites[0].x).toBe(game.editX)
    expect(reopened.courseCode).toBe(playground.code)
    project.dispose()
    reopened.dispose()
  })
})
