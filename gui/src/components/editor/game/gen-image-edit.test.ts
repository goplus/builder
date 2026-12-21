import { reactive } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { setupAigcMock } from '@/models/game/gen/aigc-mock' // Put me before importing `@/apis/aigc`
import {
  TaskErrorReason,
  TaskEventType,
  TaskType,
  type TaskParamsGenerateBackdrop,
  type TaskParamsGenerateCostume
} from '@/apis/aigc'
import * as imgUtils from '@/utils/img'
import * as cloud from '@/models/common/cloud'
import { fromText } from '@/models/common/file'
import { Backdrop } from '@/models/game/backdrop'
import { Costume } from '@/models/game/costume'
import { ImageEdit } from '@/models/game/gen/image-edit'
import { blockFirstTask, mockSaveFile } from '@/models/game/gen/test-helpers'
import { GameProject } from '@/models/game/project'
import { Sprite } from '@/models/game/sprite'
import { GenState } from './gen'

const api = setupAigcMock()

function makeSvg(name: string, fill = 'red') {
  return fromText(
    name,
    `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect fill="${fill}"/></svg>`,
    {
      meta: { imgSize: { width: 100, height: 100 } }
    }
  )
}

function makeProject() {
  const project = new GameProject()
  const sprite = Sprite.create('Fox', '')
  const costume = new Costume('idle', makeSvg('idle.svg'))
  sprite.addCostume(costume)
  project.addSprite(sprite)

  const backdrop = new Backdrop('forest', makeSvg('forest.svg', 'green'))
  project.stage.addBackdrop(backdrop)

  return { project, sprite, costume, backdrop }
}

describe('GenState image edit lifecycle', () => {
  let genState: GenState | null = null

  beforeEach(() => {
    api.reset()
    mockSaveFile()
    vi.spyOn(imgUtils, 'toPng').mockResolvedValue(new Blob(['png'], { type: 'image/png' }))
    vi.spyOn(cloud, 'createFileWithUniversalUrl').mockImplementation((url) =>
      fromText('edited.webp', `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"/>`, {
        meta: { universalUrl: url, imgSize: { width: 512, height: 512 } }
      })
    )
  })

  afterEach(() => {
    genState?.dispose()
    genState = null
    vi.restoreAllMocks()
  })

  it('edits a costume with local comments via GenerateCostume and supports iterative edits & version navigation', async () => {
    const { project, sprite, costume } = makeProject()
    genState = new GenState(project)

    let committed = 0
    await genState.startCostumeEdit(
      sprite,
      costume,
      {
        instruction: 'Add a wizard hat',
        comments: [{ id: 'c1', x: 0.5, y: 0.1, content: 'Pointy blue hat' }]
      },
      (commit) => {
        committed += 1
        commit()
      }
    )

    expect(committed).toBe(1)
    const edit = sprite.getCostumeEdit(costume.id)
    expect(edit).not.toBeNull()
    expect(edit!.versions).toHaveLength(1)
    expect(edit!.versionIndex).toBe(0)

    const createCall = vi.mocked(api.createTask).mock.calls[0]
    expect(createCall[0]).toBe(TaskType.GenerateCostume)
    const params = createCall[1] as TaskParamsGenerateCostume
    expect(params.n).toBe(1)
    expect(params.settings.referenceImageUrl).toBeTruthy()
    expect(params.settings.description).toContain('Add a wizard hat')
    expect(params.settings.description).toContain('<point>500 100</point>: Pointy blue hat')

    await vi.waitFor(() => expect(genState!.getEditState('costume', costume.id).status).toBe('finished'))
    const v1Media = genState.getEditMedia('costume', costume.id)
    expect(v1Media).not.toBeNull()

    // Iterative edit from Version 1 uses Version 1's image as reference
    await genState.startCostumeEdit(sprite, costume, { instruction: 'Make eyes glow', comments: [] })
    await vi.waitFor(() => expect(genState!.getEditState('costume', costume.id).status).toBe('finished'))
    expect(edit!.versions).toHaveLength(2)
    expect(edit!.versionIndex).toBe(1)
    const v2Media = genState.getEditMedia('costume', costume.id)
    expect(v2Media).not.toBeNull()
    expect(v2Media).not.toBe(v1Media)

    // Navigate Version 2 -> Version 1 -> Original -> Version 1
    expect(genState.canGoPreviousEditVersion('costume', costume.id)).toBe(true)
    expect(genState.canGoNextEditVersion('costume', costume.id)).toBe(false)
    genState.previousEditVersion('costume', costume.id)
    expect(edit!.versionIndex).toBe(0)
    expect(genState.getEditMedia('costume', costume.id)).toBe(v1Media)

    genState.previousEditVersion('costume', costume.id)
    expect(edit!.versionIndex).toBe(-1)
    expect(genState.getEditMedia('costume', costume.id)).toBeNull()
    expect(genState.canGoPreviousEditVersion('costume', costume.id)).toBe(false)
    expect(genState.canGoNextEditVersion('costume', costume.id)).toBe(true)

    genState.nextEditVersion('costume', costume.id)
    expect(edit!.versionIndex).toBe(0)
  })

  it('edits a backdrop via GenerateBackdrop', async () => {
    const { project, backdrop } = makeProject()
    genState = new GenState(project)

    await genState.startBackdropEdit(backdrop, { instruction: 'Turn into snowy night', comments: [] })

    const createCall = vi.mocked(api.createTask).mock.calls[0]
    expect(createCall[0]).toBe(TaskType.GenerateBackdrop)
    const params = createCall[1] as TaskParamsGenerateBackdrop
    expect(params.n).toBe(1)
    expect(params.settings.referenceImageUrl).toBeTruthy()
    expect(params.settings.description).toBe('Turn into snowy night')

    await vi.waitFor(() => expect(genState!.getEditState('backdrop', backdrop.id).status).toBe('finished'))
    expect(genState.getEditMedia('backdrop', backdrop.id)).not.toBeNull()
  })

  it('does not commit an edit version when task creation fails and allows dismissing the error', async () => {
    const { project, sprite, costume } = makeProject()
    genState = new GenState(project)

    vi.mocked(api.createTask).mockRejectedValueOnce(new Error('backend unavailable'))
    const commitSpy = vi.fn((commit: () => void) => commit())

    await expect(
      genState.startCostumeEdit(sprite, costume, { instruction: 'Change color', comments: [] }, commitSpy)
    ).rejects.toThrow()

    expect(commitSpy).not.toHaveBeenCalled()
    expect(sprite.getCostumeEdit(costume.id)).toBeNull()
    expect(genState.getEditState('costume', costume.id).status).toBe('failed')
    expect(genState.canGoPreviousEditVersion('costume', costume.id)).toBe(true)

    genState.previousEditVersion('costume', costume.id)
    expect(genState.getEditState('costume', costume.id).status).toBe('initial')
  })

  it('replaces a failed version on retry and bases retry on the last finished version', async () => {
    const { project, sprite, costume } = makeProject()
    genState = new GenState(project)

    await genState.startCostumeEdit(sprite, costume, { instruction: 'v1', comments: [] })
    await vi.waitFor(() => expect(genState!.getEditState('costume', costume.id).status).toBe('finished'))

    // Make Version 2 fail asynchronously
    let failOnce = true
    api.registerTaskHandler(TaskType.GenerateCostume, async function* (_task, _params, defaultHandler) {
      if (failOnce) {
        failOnce = false
        yield {
          type: TaskEventType.Failed,
          data: { error: { reason: TaskErrorReason.GenerationFailed, message: 'processing failed' } }
        }
        return
      }
      yield* defaultHandler()
    })
    await genState.startCostumeEdit(sprite, costume, { instruction: 'v2 fail', comments: [] })
    await vi.waitFor(() => expect(genState!.getEditState('costume', costume.id).status).toBe('failed'))
    expect(sprite.getCostumeEdit(costume.id)!.versions).toHaveLength(2)

    // Retry replaces the failed Version 2 in place
    await genState.startCostumeEdit(sprite, costume, { instruction: 'v2 retry', comments: [] })
    await vi.waitFor(() => expect(genState!.getEditState('costume', costume.id).status).toBe('finished'))
    const edit = sprite.getCostumeEdit(costume.id)!
    expect(edit.versions).toHaveLength(2)
    expect(edit.versions[1].instruction).toBe('v2 retry')
  })

  it('cancels ongoing edit tasks when explicitly cancelled or when sprite is cancelled', async () => {
    const { project, sprite, costume } = makeProject()
    genState = new GenState(project)

    const release = blockFirstTask(api, TaskType.GenerateCostume)
    await genState.startCostumeEdit(sprite, costume, { instruction: 'slow edit', comments: [] })
    expect(genState.isEditBusy('costume', costume.id)).toBe(true)

    await genState.cancelSprite(sprite)
    expect(api.cancelTask).toHaveBeenCalledTimes(1)
    expect(genState.isEditBusy('costume', costume.id)).toBe(false)
    release()
  })

  it('probes persisted edits on cold load and resets runtime state when signed-in user changes', async () => {
    const { project, sprite, costume, backdrop } = makeProject()
    const costumeTask = await api.createTask(TaskType.GenerateCostume, {
      settings: {
        name: 'idle',
        description: 'v1',
        facing: 'unspecified' as never,
        artStyle: 'unspecified' as never,
        perspective: 'unspecified' as never,
        referenceImageUrl: null
      },
      n: 1
    })
    const backdropTask = await api.createTask(TaskType.GenerateBackdrop, {
      settings: {
        name: 'forest',
        category: 'unspecified' as never,
        description: 'v1',
        artStyle: 'unspecified' as never,
        perspective: 'unspecified' as never,
        referenceImageUrl: null
      },
      n: 1
    })
    // Wait for mock tasks to complete
    await flushPromises()

    const costumeEdit = new ImageEdit(costume.id)
    costumeEdit.pushVersion({ taskId: costumeTask.id, instruction: 'v1', comments: [] })
    sprite.setCostumeEdit(costumeEdit)

    const backdropEdit = new ImageEdit(backdrop.id)
    backdropEdit.pushVersion({ taskId: backdropTask.id, instruction: 'v1', comments: [] })
    project.stage.setBackdropEdit(backdropEdit)

    const signedIn = reactive({ username: 'alice' })
    genState = new GenState(project, signedIn)

    await vi.waitFor(() => expect(genState!.getEditState('costume', costume.id).status).toBe('finished'))
    await vi.waitFor(() => expect(genState!.getEditState('backdrop', backdrop.id).status).toBe('finished'))

    // Switching user re-probes cleanly
    signedIn.username = 'bob'
    await flushPromises()
    await vi.waitFor(() => expect(genState!.getEditState('costume', costume.id).status).toBe('finished'))
  })
})
