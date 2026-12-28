import { flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setupAigcMock } from '@/models/game/gen/aigc-mock' // Put me before importing `@/apis/aigc` to ensure the mock is set up correctly
import { mountPages, setupPageTests, signIn } from '@/apps/xbuilder/pages/test' // Initializes page mocks before app modules load
import { TaskType } from '@/apis/aigc'
import * as assetApis from '@/apis/asset'
import * as cloud from '@/models/common/cloud'
import { fromText } from '@/models/common/file'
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

describe('stage asset generation', () => {
  setupPageTests()

  beforeEach(async () => {
    api.reset()
    await signIn()
    mockSaveFile()
    vi.mocked(assetApis.listAssets).mockResolvedValue({ total: 0, data: [] })
    vi.spyOn(cloud, 'createFileWithUniversalUrl').mockImplementation((url) =>
      fromText('forest.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360"/>', {
        meta: { universalUrl: url, imgSize: { width: 480, height: 360 } }
      })
    )
  })

  it('collapses a running backdrop generation into the list, then reopens and uses it', async () => {
    const { get, has, untilShown, project, history } = await openEditor('stage/backdrops')
    await untilShown('Add backdrop')
    const backdropCount = project.stage.backdrops.length
    const release = blockFirstTask(api, TaskType.GenerateBackdrop)
    await get('Add backdrop').trigger('click')
    await get('Generate backdrop').trigger('click')
    await untilShown('Backdrop generation modal')
    expect(has('Minimize')).toBe(false)

    const description = () => get('Backdrop generation settings').get('textarea')
    await description().setValue('A dark forest')
    await get('Submit').trigger('click')
    await vi.waitFor(() => expect(description().element.value).toContain('Enriched'))
    expect(project.stage.backdropGens).toEqual([])
    await flushPromises()
    await get('Submit').trigger('click')
    await untilShown('Minimize')
    await get('Minimize').trigger('click')
    await vi.waitFor(() => expect(has('Backdrop generation modal')).toBe(false))
    await untilShown('Backdrop generation item')
    release()

    await get('Backdrop generation item').trigger('click')
    await untilShown('Backdrop image item')
    expect(description().element.value).toContain('Enriched')
    await get('Backdrop image item').trigger('click')
    await get('Use').trigger('click')
    await vi.waitFor(() => expect(project.stage.backdrops).toHaveLength(backdropCount + 1))
    expect(project.stage.backdropGens).toEqual([])
    expect(project.stage.defaultBackdrop).toBe(project.stage.backdrops.at(-1))

    await history.undo()
    expect(project.stage.backdrops).toHaveLength(backdropCount)
    await untilShown('Backdrop generation item')
    await get('Backdrop generation item').get('[aria-label="Options button"]').trigger('click')
    await untilShown('Remove')
    await get('Remove').trigger('click')
    await vi.waitFor(() => expect(has('Backdrop generation item')).toBe(false))
  })

  it('collapses a running sound generation into the list, then reopens and uses it', async () => {
    vi.spyOn(cloud, 'createFileWithUniversalUrl').mockImplementation((url) =>
      fromText('sound.wav', '', { type: 'audio/wav', meta: { universalUrl: url } })
    )
    const { get, has, untilShown, project, history } = await openEditor('stage/sounds')
    await untilShown('Add sound')
    const soundCount = project.sounds.length
    const release = blockFirstTask(api, TaskType.GenerateSound)
    await get('Add sound').trigger('click')
    await get('Generate sound').trigger('click')
    await untilShown('Sound generation modal')
    expect(has('Minimize')).toBe(false)

    const description = () => get('Sound generation settings').get('textarea')
    await description().setValue('Magic jump')
    await get('Submit').trigger('click')
    await vi.waitFor(() => expect(description().element.value).toContain('Enriched'))
    expect(project.soundGens).toEqual([])
    await flushPromises()
    await get('Submit').trigger('click')
    await untilShown('Minimize')
    await get('Minimize').trigger('click')
    await vi.waitFor(() => expect(has('Sound generation modal')).toBe(false))
    await untilShown('Sound generation item')
    release()

    await get('Sound generation item').trigger('click')
    await vi.waitFor(async () => {
      await get('Sound candidate item').trigger('click')
      expect(project.soundGens[0].soundVersions.current?.soundIndex).toBe(0)
    })
    await get('Use').trigger('click')
    await vi.waitFor(() => expect(project.sounds).toHaveLength(soundCount + 1))
    expect(project.soundGens).toEqual([])

    await history.undo()
    expect(project.sounds).toHaveLength(soundCount)
    await untilShown('Sound generation item')
    await get('Sound generation item').get('[aria-label="Options button"]').trigger('click')
    await untilShown('Remove')
    await get('Remove').trigger('click')
    await vi.waitFor(() => expect(has('Sound generation item')).toBe(false))
  })
})
