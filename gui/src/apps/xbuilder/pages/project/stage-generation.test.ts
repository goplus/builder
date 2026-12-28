import { flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setupAigcMock } from '@/models/game/gen/aigc-mock' // Put me before importing `@/apis/aigc` to ensure the mock is set up correctly
import { mountPages, setupPageTests, signIn } from '@/apps/xbuilder/pages/test' // Initializes page mocks before app modules load
import { createTask, SoundGenCategory, TaskType } from '@/apis/aigc'
import * as assetApis from '@/apis/asset'
import * as cloud from '@/models/common/cloud'
import { fromText, type Metadata } from '@/models/common/file'
import type { GameProject } from '@/models/game/project'
import { SoundGen } from '@/models/game/gen/sound-gen'
import { GenVersions } from '@/models/game/gen/versions'
import { blockFirstTask, mockSaveFile } from '@/models/game/gen/test-helpers'
import GameEditorStateProvider from '@/components/editor/game/GameEditorStateProvider.vue'

vi.mock('@/components/editor/game/stage/sound/waveform/WaveformPlayer.vue', () => ({
  default: { render: () => null }
}))

const api = setupAigcMock()

async function openEditor(path: string) {
  const { wrapper } = await mountPages(`/editor/alice/First%20flight/${path}`)
  const get = (label: string) => wrapper.get(`[aria-label^="${label}"]`)
  const has = (label: string) => wrapper.find(`[aria-label^="${label}"]`).exists()
  const untilShown = (label: string) => vi.waitFor(() => expect(has(label), label).toBe(true), { timeout: 4000 })
  await vi.waitFor(() => expect(wrapper.findComponent(GameEditorStateProvider).exists()).toBe(true), { timeout: 4000 })
  const { project, history } = wrapper.getComponent(GameEditorStateProvider).props('state')
  return { wrapper, get, has, untilShown, project, history }
}

const cases = [
  {
    kind: 'Backdrop',
    path: 'stage/backdrops',
    taskType: TaskType.GenerateBackdrop,
    candidate: 'Backdrop image item',
    getAssets: ({ stage }: GameProject) => stage.backdrops,
    getGens: ({ stage }: GameProject) => stage.backdropGens,
    getSelected: ({ stage }: GameProject) => stage.backdropGens[0].versions.current?.imageIndex,
    makeFile: (meta: Metadata) =>
      fromText('forest.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360"/>', {
        meta: { ...meta, imgSize: { width: 480, height: 360 } }
      })
  },
  {
    kind: 'Sound',
    path: 'stage/sounds',
    taskType: TaskType.GenerateSound,
    candidate: 'Sound candidate item',
    getAssets: ({ sounds }: GameProject) => sounds,
    getGens: ({ soundGens }: GameProject) => soundGens,
    getSelected: ({ soundGens }: GameProject) => soundGens[0].soundVersions.current?.soundIndex,
    makeFile: (meta: Metadata) => fromText('sound.wav', '', { type: 'audio/wav', meta })
  }
]

describe('stage asset generation', () => {
  setupPageTests()

  beforeEach(async () => {
    api.reset()
    await signIn()
    mockSaveFile()
    vi.mocked(assetApis.listAssets).mockResolvedValue({ total: 0, data: [] })
  })

  it.each(cases)(
    'collapses a running $kind generation into the list, then reopens, uses and removes it',
    async ({ kind, path, taskType, candidate, getAssets, getGens, getSelected, makeFile }) => {
      vi.spyOn(cloud, 'createFileWithUniversalUrl').mockImplementation((url) => makeFile({ universalUrl: url }))
      const { get, has, untilShown, project, history } = await openEditor(path)
      await untilShown(`Add ${kind.toLowerCase()}`)
      const assetCount = getAssets(project).length
      const release = blockFirstTask(api, taskType)
      await get(`Add ${kind.toLowerCase()}`).trigger('click')
      await get(`Generate ${kind.toLowerCase()}`).trigger('click')
      await untilShown(`${kind} generation modal`)
      expect(has('Minimize')).toBe(false)

      const description = () => get(`${kind} generation settings`).get('textarea')
      await description().setValue('Magic forest')
      await get('Submit').trigger('click')
      await vi.waitFor(() => expect(description().element.value).toContain('Enriched'))
      expect(getGens(project)).toEqual([])
      await flushPromises()
      await get('Submit').trigger('click')
      await untilShown('Minimize')
      await get('Minimize').trigger('click')
      await vi.waitFor(() => expect(has(`${kind} generation modal`)).toBe(false))
      await untilShown(`${kind} generation item`)
      release()

      await get(`${kind} generation item`).trigger('click')
      await vi.waitFor(async () => {
        await get(candidate).trigger('click')
        expect(getSelected(project)).toBe(0)
      })
      expect(description().element.value).toContain('Enriched')
      await get('Use').trigger('click')
      await vi.waitFor(() => expect(getAssets(project)).toHaveLength(assetCount + 1))
      expect(getGens(project)).toEqual([])

      await history.undo()
      expect(getAssets(project)).toHaveLength(assetCount)
      await untilShown(`${kind} generation item`)
      await get(`${kind} generation item`).get('[aria-label="Options button"]').trigger('click')
      await untilShown('Remove')
      await get('Remove').trigger('click')
      await vi.waitFor(() => expect(has(`${kind} generation item`)).toBe(false))
    }
  )

  it('leaves a generated sound as it is while looking at voiceover settings', async () => {
    vi.spyOn(cloud, 'createFileWithUniversalUrl').mockImplementation((url) =>
      fromText('sound.wav', '', { type: 'audio/wav', meta: { universalUrl: url } })
    )
    const { get, has, untilShown, project } = await openEditor('stage/sounds')
    await untilShown('Add sound')
    const gen = new SoundGen({
      soundVersions: new GenVersions([
        {
          taskId: (await createTask(TaskType.GenerateSound, { settings: { description: 'Coin' }, n: 4 })).id,
          settings: { name: '', description: 'Coin', category: SoundGenCategory.Effect, duration: null },
          soundIndex: 0
        }
      ])
    })
    project.addSoundGen(gen)
    await untilShown('Sound generation item')
    await get('Sound generation item').trigger('click')
    await untilShown('Sound candidate item')
    const files = project.exportFiles()

    await get('Mode speech').trigger('click')
    await untilShown('Speech synthesis settings')
    expect(has('Sound candidate item')).toBe(false)
    expect(get('Use').attributes('disabled')).toBeDefined()
    expect(get('Sound generation item').text()).toContain('Coin')
    expect(project.exportFiles()).toBe(files)

    await get('Mode sound').trigger('click')
    await untilShown('Sound candidate item')

    api.injectErrorOnce('createTask', new Error('quota exceeded'))
    await get('Mode speech').trigger('click')
    await get('Speech text').setValue('Off we go')
    await get('Submit').trigger('click')
    await vi.waitFor(() => get('Speech result').get('button').trigger('click'))
    expect(project.exportFiles()).toBe(files)
    await untilShown('Sound candidate item')

    api.injectErrorOnce('createTask', new Error('quota exceeded'))
    await get('Mode speech').trigger('click')
    await get('Speech text').setValue('Off we go')
    await get('Submit').trigger('click')
    await vi.waitFor(() => expect(get('Speech result').text()).toMatch(/failed/i))
    await get('Mode sound').trigger('click')
    await untilShown('Sound candidate item')
  })

  it('remembers the latest mode with results, including one submitted right before collapsing', async () => {
    vi.spyOn(cloud, 'createFileWithUniversalUrl').mockImplementation((url) =>
      fromText('sound.wav', '', { type: 'audio/wav', meta: { universalUrl: url } })
    )
    // The finished voiceover card decodes its audio to draw the waveform.
    vi.stubGlobal(
      'AudioContext',
      class {
        decodeAudioData = async () => ({ numberOfChannels: 1, length: 0, getChannelData: () => new Float32Array() })
      }
    )
    const { get, has, untilShown, project, history } = await openEditor('stage/sounds')
    await untilShown('Add sound')
    await get('Add sound').trigger('click')
    await get('Generate sound').trigger('click')
    await untilShown('Sound generation modal')
    const description = () => get('Sound generation settings').get('textarea')
    await description().setValue('Coin')
    await get('Submit').trigger('click')
    await vi.waitFor(() => expect(description().element.value).toContain('Enriched'))
    await flushPromises()
    await get('Submit').trigger('click')
    await untilShown('Sound candidate item')

    let release!: () => void
    const blocked = new Promise<void>((resolve) => (release = resolve))
    vi.mocked(createTask).mockImplementationOnce(async (type, params) => {
      await blocked
      return api.createTask(type, params)
    })
    await get('Mode speech').trigger('click')
    await get('Speech text').setValue('Off we go')
    await get('Submit').trigger('click')
    await get('Minimize').trigger('click')
    await vi.waitFor(() => expect(has('Sound generation modal')).toBe(false))
    await get('Sound generation item').trigger('click')
    await untilShown('Speech result')

    release()
    await vi.waitFor(() => expect(project.soundGens[0].mode).toBe('speech'))
    expect(history.getUndoAction()?.name.en).toBe('Generate voiceover')
    await vi.waitFor(() => expect(get('Sound generation item').text()).toContain('Off we go'))

    await get('Mode sound').trigger('click')
    await untilShown('Sound candidate item')
    expect(get('Sound generation item').text()).toContain('Enriched')
    await get('Minimize').trigger('click')
    await vi.waitFor(() => expect(has('Sound generation modal')).toBe(false))
    await get('Sound generation item').trigger('click')
    await untilShown('Sound candidate item')

    await get('Mode speech').trigger('click')
    await untilShown('Speech result')
    await get('Use').trigger('click')
    await vi.waitFor(() => expect(project.sounds.map((s) => s.name)).toEqual([expect.stringMatching(/off we go/i)]))
    expect(project.soundGens).toEqual([])
  })

  it('shows a failure only with the settings it came from', async () => {
    const { get, has, untilShown } = await openEditor('stage/sounds')
    await untilShown('Add sound')
    await get('Add sound').trigger('click')
    await get('Generate sound').trigger('click')
    await untilShown('Mode speech')
    await get('Mode speech').trigger('click')
    await get('Speech text').setValue('Off we go')
    api.injectErrorOnce('createTask', new Error('quota exceeded'))
    await get('Submit').trigger('click')
    await vi.waitFor(() => expect(get('Speech result').text()).toMatch(/failed/i))

    await get('Mode sound').trigger('click')
    expect(has('Gen result selector')).toBe(false)
    await get('Mode speech').trigger('click')
    expect(has('Speech result')).toBe(true)
  })

  it('asks before dropping a generation that has not started', async () => {
    const { get, has, untilShown, project } = await openEditor('stage/sounds')
    await untilShown('Add sound')
    await get('Add sound').trigger('click')
    await get('Generate sound').trigger('click')
    await untilShown('Sound generation modal')
    await get('Close').trigger('click')
    await vi.waitFor(() => expect(document.body.textContent).toContain('Exit sound generation?'))
    expect(has('Sound generation modal')).toBe(true)
    expect(project.soundGens).toEqual([])
  })
})
