import { describe, it, expect, vi, beforeEach } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { setupAigcMock } from './aigc-mock' // Put me before importing `@/apis/aigc` to ensure the mock is set up correctly
import { createI18n } from '@/utils/i18n'
import { TaskType } from '@/apis/aigc'
import * as fileHelpers from '@/models/common/file'
import { mockFile, sndConfig, sndFiles } from '../../common/test'
import { makeSpxProject } from '../common/test'
import { Costume } from '../costume'
import { Sprite } from '../sprite'
import { AnimationGen } from './animation-gen'
import { SpriteResourceGen } from './sprite-resource-gen'
import { mockSaveFile } from './test-helpers'

const aigcMock = setupAigcMock()
const i18n = createI18n({ lang: 'en' })
vi.spyOn(fileHelpers, 'getImageSize')

const config = { startTime: 0, duration: 1100, interval: 200 }
const edited = { startTime: 200, duration: 800, interval: 100 }

function setup() {
  const project = makeSpxProject()
  const sprite = Sprite.create('TestSprite', '')
  const costume = new Costume('default', mockFile())
  sprite.addCostume(costume)
  project.addSprite(sprite)
  const gen = new AnimationGen(i18n, sprite, project, {
    settings: { description: 'A walking animation' },
    referenceCostumeId: costume.id
  })
  const draft = new SpriteResourceGen(gen)
  return { project, sprite, gen, draft }
}

function framesOf(version: SpriteResourceGen['versions'][number]) {
  if (version.type !== 'animation') throw new Error('animation version expected')
  return version.framesConfig
}

describe('SpriteResourceGen', () => {
  beforeEach(() => {
    aigcMock.reset()
    vi.mocked(fileHelpers.getImageSize).mockResolvedValue({ width: 512, height: 512 })
    mockSaveFile()
  })

  it('tracks animation versions, syncs framesConfig edits, and resets stale finish results', async () => {
    const { gen, draft } = setup()
    // Edits before any completed version are ignored.
    gen.setFramesConfig(config)
    expect(draft.versions).toHaveLength(0)

    await gen.generateVideo()
    expect(draft.versions).toHaveLength(1)
    expect(draft.index).toBe(0)
    // generateVideo resets framesConfig, so the fresh version starts without one.
    expect(framesOf(draft.versions[0])).toBeUndefined()

    gen.setFramesConfig(config)
    expect(framesOf(draft.versions[0])).toEqual(config)
    await gen.finish()
    expect(gen.finishState.status).toBe('finished')

    // Updating framesConfig on a finished version updates the snapshot and invalidates the old extraction.
    gen.setFramesConfig(edited)
    expect(framesOf(draft.versions[0])).toEqual(edited)
    expect(gen.finishState.status).toBe('initial')
    expect(gen.result).toBeUndefined()

    // Regenerating clears active video/config without mutating the earlier version snapshot.
    const regenerating = gen.generateVideo()
    expect(framesOf(draft.versions[0])).toEqual(edited)
    await regenerating
    expect(draft.versions).toHaveLength(2)

    draft.select(-1)
    expect(draft.index).toBe(-1)
    gen.setFramesConfig(config)
    expect(framesOf(draft.versions[0])).toEqual(edited)
  })

  it('drops transient finish state when reloading a draft saved mid-extraction', async () => {
    const { project, sprite, gen, draft } = setup()
    await gen.generateVideo()
    gen.setFramesConfig(config)

    let resumeExtract!: () => void
    aigcMock.registerTaskHandler(TaskType.ExtractVideoFrames, async function* (_task, _params, defaultHandler) {
      await new Promise<void>((resolve) => (resumeExtract = resolve))
      yield* defaultHandler()
    })

    const finishing = gen.finish()
    await flushPromises()
    expect(gen.finishState.status).toBe('running')

    const [rawStored, rawFiles] = draft.export()
    const reloaded = SpriteResourceGen.load(i18n, sprite, project, sndConfig(rawStored), sndFiles(rawFiles))
    expect(reloaded.gen.finishState.status).toBe('initial')
    expect(reloaded.gen.result).toBeUndefined()

    resumeExtract()
    await finishing
    await flushPromises()
    expect(reloaded.gen.finishState.status).toBe('initial')
  })

  it('resumes an in-flight generation on reload while preserving earlier version trim', async () => {
    const { project, sprite, gen, draft } = setup()
    await gen.generateVideo()
    gen.setFramesConfig(edited)

    let resumeVideo!: () => void
    aigcMock.registerTaskHandler(TaskType.GenerateAnimationVideo, async function* (_task, _params, defaultHandler) {
      await new Promise<void>((resolve) => (resumeVideo = resolve))
      yield* defaultHandler()
    })

    const regenerating = gen.generateVideo()
    await flushPromises()
    expect(draft.busy).toBe(true)

    const [rawStored, rawFiles] = draft.export()
    const reloaded = SpriteResourceGen.load(i18n, sprite, project, sndConfig(rawStored), sndFiles(rawFiles))
    expect(reloaded.versions).toHaveLength(1)
    expect(reloaded.index).toBe(0)
    expect(reloaded.busy).toBe(true)

    resumeVideo()
    await regenerating
    await flushPromises()

    expect(reloaded.busy).toBe(false)
    expect(reloaded.versions).toHaveLength(2)
    expect(reloaded.index).toBe(1)
    reloaded.select(0)
    expect.assert(reloaded.gen instanceof AnimationGen)
    expect(reloaded.gen.framesConfig).toEqual(edited)
  })
})
