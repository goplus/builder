import { nextTick, reactive } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setupAigcMock } from '@/models/game/gen/aigc-mock' // Put me before importing `@/apis/aigc`
import { TaskErrorReason, TaskEventType, TaskType, type TaskParamsEditImage } from '@/apis/aigc'
import { Cancelled } from '@/utils/exception'
import * as imgUtils from '@/utils/img'
import * as cloud from '@/models/common/cloud'
import { fromText } from '@/models/common/file'
import { Backdrop } from '@/models/game/backdrop'
import { Costume } from '@/models/game/costume'
import { blockFirstTask, mockSaveFile } from '@/models/game/gen/test-helpers'
import { GameProject } from '@/models/game/project'
import { Sprite } from '@/models/game/sprite'
import { GenState } from './gen'

const api = setupAigcMock()

function makeSvg(name: string) {
  return fromText(name, '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"/>', {
    meta: { imgSize: { width: 100, height: 100 } }
  })
}

function makeProject() {
  const project = new GameProject()
  const sprite = Sprite.create('Fox', '')
  const costume = new Costume('idle', makeSvg('idle.svg'))
  sprite.addCostume(costume)
  project.addSprite(sprite)

  return { project, sprite, costume }
}

describe('GenState image edit', () => {
  let genState: GenState | null = null

  beforeEach(() => {
    api.reset()
    mockSaveFile()
    vi.spyOn(imgUtils, 'toPng').mockResolvedValue(new Blob(['png'], { type: 'image/png' }))
    vi.spyOn(cloud, 'createFileWithUniversalUrl').mockImplementation((url) =>
      fromText('edited.webp', '', { meta: { universalUrl: url, imgSize: { width: 512, height: 512 } } })
    )
  })

  afterEach(() => {
    genState?.dispose()
    genState = null
    vi.restoreAllMocks()
  })

  async function waitForStatus(costume: Costume, status: string) {
    await vi.waitFor(() => expect(genState!.getEditState(costume).status).toBe(status))
  }

  it('edits from the viewed draft and steps between drafts, not back to the original', async () => {
    const { project, costume } = makeProject()
    genState = new GenState(project)

    await genState.startEdit(costume, {
      instruction: 'Add a wizard hat',
      comments: [{ id: 'c1', x: 0.5, y: 0.1, content: 'Pointy blue hat' }]
    })
    await waitForStatus(costume, 'finished')
    const params = vi.mocked(api.createTask).mock.calls[0][1] as TaskParamsEditImage
    expect(params.points).toEqual([{ x: 500, y: 100, instruction: 'Pointy blue hat' }])
    const v1 = genState.getEditMedia(costume)

    const saveFile = mockSaveFile()
    await genState.startEdit(costume, { instruction: 'Make eyes glow', comments: [] })
    await waitForStatus(costume, 'finished')
    expect(saveFile.mock.lastCall![0]).toBe(v1)

    genState.previousEditVersion(costume)
    expect(genState.getEditMedia(costume)).toBe(v1)
    expect(genState.canGoPreviousEditVersion(costume)).toBe(false)
    expect(genState.canGoNextEditVersion(costume)).toBe(true)
  })

  it('records no draft when task creation fails, and lets the failure be dismissed', async () => {
    const { project, costume } = makeProject()
    genState = new GenState(project)
    vi.mocked(api.createTask).mockRejectedValueOnce(new Error('backend unavailable'))

    await expect(genState.startEdit(costume, { instruction: 'Change color', comments: [] })).rejects.toThrow()

    expect(costume.edit).toBeNull()
    expect(genState.getEditState(costume).status).toBe('failed')
    genState.previousEditVersion(costume)
    expect(genState.getEditState(costume).status).toBe('initial')
  })

  it('lets Next leave a failed start attempt made on an earlier draft', async () => {
    const { project, costume } = makeProject()
    genState = new GenState(project)
    await genState.startEdit(costume, { instruction: 'v1', comments: [] })
    await waitForStatus(costume, 'finished')
    await genState.startEdit(costume, { instruction: 'v2', comments: [] })
    await waitForStatus(costume, 'finished')
    const v2 = genState.getEditMedia(costume)
    genState.previousEditVersion(costume)
    vi.mocked(api.createTask).mockRejectedValueOnce(new Error('backend unavailable'))
    await expect(genState.startEdit(costume, { instruction: 'v3', comments: [] })).rejects.toThrow()

    expect(genState.canGoNextEditVersion(costume)).toBe(true)
    genState.nextEditVersion(costume)

    expect(genState.getEditMedia(costume)).toBe(v2)
  })

  it('after a reload, retrying a failed draft replaces it and edits the last finished one', async () => {
    const { project, costume } = makeProject()
    genState = new GenState(project)
    await genState.startEdit(costume, { instruction: 'v1', comments: [] })
    await waitForStatus(costume, 'finished')
    const v1 = genState.getEditMedia(costume)
    api.registerTaskHandler(TaskType.EditCostume, async function* (_task, params, defaultHandler) {
      if (params.instruction !== 'v2') return yield* defaultHandler()
      yield {
        type: TaskEventType.Failed,
        data: { error: { reason: TaskErrorReason.GenerationFailed, message: 'processing failed' } }
      }
    })
    await genState.startEdit(costume, { instruction: 'v2', comments: [] })
    await waitForStatus(costume, 'failed')

    const files = project.exportFiles()
    genState.dispose()
    const reloaded = new GameProject()
    await reloaded.loadFiles(files)
    genState = new GenState(reloaded)
    const reloadedCostume = reloaded.sprites[0].costumes[0]
    await waitForStatus(reloadedCostume, 'failed')
    const saveFile = mockSaveFile()
    await genState.startEdit(reloadedCostume, { instruction: 'v2 retry', comments: [] })

    expect(saveFile.mock.lastCall![0].meta.universalUrl).toBe(v1!.meta.universalUrl)
    expect(reloadedCostume.edit!.items.map((v) => v.instruction)).toEqual(['v1', 'v2 retry'])
  })

  it('stops before creating a task if its costume disappears during upload', async () => {
    const { project, sprite, costume } = makeProject()
    genState = new GenState(project)
    mockSaveFile().mockImplementationOnce(async () => {
      sprite.removeCostume(costume.id)
      await nextTick()
      return 'kodo://mock-bucket/idle.png'
    })

    await expect(genState.startEdit(costume, { instruction: 'add a hat', comments: [] })).rejects.toThrow(Cancelled)
    expect(api.createTask).not.toHaveBeenCalled()
    expect(genState.isEditBusy(costume)).toBe(false)
  })

  it('cancels a running edit when its sprite is removed', async () => {
    const { project, sprite, costume } = makeProject()
    genState = new GenState(project)
    const release = blockFirstTask(api, TaskType.EditCostume)
    await genState.startEdit(costume, { instruction: 'slow edit', comments: [] })

    await genState.cancelSprite(sprite)

    expect(api.cancelTask).toHaveBeenCalledTimes(1)
    expect(genState.isEditBusy(costume)).toBe(false)
    release()
  })

  it.each(['edit', 'apply'] as const)(
    'cancels a pending %s when the account changes in the same editor',
    async (op) => {
      const { project, costume } = makeProject()
      const signedIn = reactive({ username: 'alice' })
      genState = new GenState(project, signedIn)
      const input = { instruction: 'add a hat', comments: [] }
      if (op === 'apply') {
        await genState.startEdit(costume, input)
        await waitForStatus(costume, 'finished')
      }
      const original = costume.img
      const draft = costume.edit
      const switchAccount = async (commit: () => void, validate?: () => void) => {
        signedIn.username = 'bob'
        await nextTick()
        validate?.()
        commit()
      }
      const action =
        op === 'edit' ? genState.startEdit(costume, input, switchAccount) : genState.applyEdit(costume, switchAccount)
      await expect(action).rejects.toThrow(Cancelled)
      expect(costume.img).toBe(original)
      expect(costume.edit).toBe(draft)
    }
  )

  it('does not apply a stale draft after the selected version changes before commit', async () => {
    const { project, costume } = makeProject()
    genState = new GenState(project)
    for (const instruction of ['red hat', 'blue hat']) {
      await genState.startEdit(costume, { instruction, comments: [] })
      await waitForStatus(costume, 'finished')
    }
    const original = costume.img
    const applying = genState.applyEdit(costume, (commit, validate) => {
      costume.edit!.previous()
      validate!()
      commit()
    })
    await expect(applying).rejects.toThrow(Cancelled)
    expect(costume.img).toBe(original)
    expect(costume.edit?.current?.instruction).toBe('red hat')
  })

  it('does not fall back to the original when a completed parent draft cannot be probed', async () => {
    const { project, costume } = makeProject()
    genState = new GenState(project)
    await genState.startEdit(costume, { instruction: 'add a hat', comments: [] })
    await waitForStatus(costume, 'finished')
    api.registerTaskHandler(TaskType.EditCostume, async function* () {
      yield {
        type: TaskEventType.Failed,
        data: { error: { reason: TaskErrorReason.GenerationFailed, message: 'edit failed' } }
      }
    })
    await genState.startEdit(costume, { instruction: 'make the hat red', comments: [] })
    await waitForStatus(costume, 'failed')
    const files = project.exportFiles()
    genState.dispose()
    const reloaded = new GameProject()
    await reloaded.loadFiles(files)
    api.injectErrorOnce('subscribeTaskEvents', new TypeError('network interruption on first draft'))
    genState = new GenState(reloaded)
    const live = reloaded.sprites[0].costumes[0]
    await waitForStatus(live, 'failed')
    const first = await api.getTask(live.edit!.items[0].taskId)
    if (first.result == null || !('imageUrl' in first.result)) throw new Error('expected a completed draft')
    const firstUrl = first.result.imageUrl
    const source = genState.getEditSource(live)
    if (source.status !== 'failed') throw new Error('expected an interrupted subscription')
    await expect(genState.startEdit(live, { instruction: 'retry', comments: [] })).rejects.toThrow()
    expect(api.createTask).toHaveBeenCalledTimes(2)
    source.retry()
    await vi.waitFor(() => expect(genState!.getEditSource(live).result?.meta.universalUrl).toBe(firstUrl))
  })

  it('uses the edited image directly when its bitmap resolution is integral', async () => {
    const { project } = makeProject()
    const backdrop = new Backdrop('sky', fromText('sky.png', '', { meta: { imgSize: { width: 256, height: 256 } } }))
    project.stage.addBackdrop(backdrop)
    genState = new GenState(project)
    await genState.startEdit(backdrop, { instruction: 'make it green', comments: [] })
    await vi.waitFor(() => expect(genState!.getEditState(backdrop).status).toBe('finished'))
    const edited = genState.getEditMedia(backdrop)
    const draft = backdrop.edit
    await genState.applyEdit(backdrop)
    expect(backdrop.img).toBe(edited)
    expect(backdrop.bitmapResolution).toBe(2)
    expect(await backdrop.getSize()).toEqual({ width: 256, height: 256 })

    backdrop.setEdit(draft)
    expect(genState.getApplyState(backdrop).status).toBe('initial')
  })

  it.each(['costume', 'backdrop'] as const)(
    'keeps the %s size and pivot when the edit has a different aspect ratio',
    async (kind) => {
      const { project, costume } = makeProject()
      const portrait = fromText('portrait.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="400"/>', {
        meta: { imgSize: { width: 200, height: 400 } }
      })
      const target = kind === 'costume' ? costume : new Backdrop('forest', portrait)
      if (target instanceof Backdrop) project.stage.addBackdrop(target)
      else target.setImg(portrait)
      target.setBitmapResolution(2)
      target.setPivot({ x: 25, y: 175 })
      genState = new GenState(project)
      await genState.startEdit(target, { instruction: 'make it green', comments: [] })
      await vi.waitFor(() => expect(genState!.getEditState(target).status).toBe('finished'))
      await genState.applyEdit(target)
      expect(await target.getSize()).toEqual({ width: 100, height: 200 })
      expect(target.pivot).toEqual({ x: 25, y: 175 })
      expect(imgUtils.toPng).toHaveBeenLastCalledWith(
        expect.any(Blob),
        { width: 200, height: 400 },
        kind === 'costume' ? 'contain' : 'cover'
      )
    }
  )
})
