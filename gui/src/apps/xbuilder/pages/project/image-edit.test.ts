import { DOMWrapper, flushPromises } from '@vue/test-utils'
import { computed, ref } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setupAigcMock } from '@/models/game/gen/aigc-mock' // Put me before importing `@/apis/aigc`
import { mountPages, setupPageTests, signIn } from '@/apps/xbuilder/pages/test' // Initializes page mocks before app modules load
import * as dom from '@/utils/dom'
import * as imgUtils from '@/utils/img'
import * as imgRendering from '@/utils/img-rendering'
import { TaskErrorReason, TaskEventType, TaskType } from '@/apis/aigc'
import * as assetApis from '@/apis/asset'
import { ApiException, ApiExceptionCode } from '@/apis/common/exception'
import * as cloud from '@/models/common/cloud'
import { fromText, toConfig } from '@/models/common/file'
import { Backdrop } from '@/models/game/backdrop'
import { Costume } from '@/models/game/costume'
import { blockFirstTask, mockSaveFile } from '@/models/game/gen/test-helpers'
import { GenVersions } from '@/models/game/gen/versions'
import { Sprite } from '@/models/game/sprite'
import GameEditorStateProvider from '@/components/editor/game/GameEditorStateProvider.vue'
import ImageEditComments from '@/components/editor/game/common/image-edit/ImageEditComments.vue'

const api = setupAigcMock()

function makeSvg(name: string, width: number, height: number, fill = 'blue') {
  return fromText(
    name,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="${fill}"/></svg>`,
    { meta: { imgSize: { width, height } } }
  )
}

describe('in-place AI editing for costumes and backdrops', () => {
  setupPageTests()

  beforeEach(async () => {
    api.reset()
    await signIn()
    mockSaveFile()
    vi.spyOn(imgUtils, 'toPng').mockResolvedValue(new Blob(['png'], { type: 'image/png' }))
    vi.mocked(assetApis.listAssets).mockResolvedValue({ total: 0, data: [] })
    let seq = 0
    vi.spyOn(cloud, 'createFileWithUniversalUrl').mockImplementation((url) => {
      seq += 1
      return fromText(
        `edited-${seq}.webp`,
        `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" fill="green"/></svg>`,
        { meta: { universalUrl: url, imgSize: { width: 512, height: 512 } } }
      )
    })
  })

  it('edits a costume through multiple versions, applies one with size preserved, and supports Undo', async () => {
    const { wrapper } = await mountPages('/editor/alice/First%20flight')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Sprites panel"]').exists()).toBe(true), { timeout: 4000 })

    const state = wrapper.getComponent(GameEditorStateProvider).props('state')
    const { project } = state
    const sprite = Sprite.create('Fox', '')
    const originalImg = makeSvg('idle.svg', 100, 100)
    const costume = new Costume('idle', originalImg, { bitmapResolution: 1, pivot: { x: 50, y: 80 } })
    sprite.addCostume(costume)
    project.addSprite(sprite)
    state.selectCostume(sprite.id, costume.id)

    await vi.waitFor(() => expect(wrapper.find('[aria-label="Ai edit entry"]').exists()).toBe(true))

    // Expand bottom bar and generate Version 1
    await wrapper.get('[aria-label="Ai edit entry"]').trigger('click')
    await wrapper.get('[aria-label="Costume edit instructions"] textarea').setValue('Add a red cape')
    await wrapper.get('[aria-label="Edit costume submit"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Version 1'))
    const instructions = () =>
      (wrapper.get('[aria-label="Costume edit instructions"] textarea').element as HTMLTextAreaElement).value
    await vi.waitFor(() => expect(instructions()).toBe(''))
    expect(costume.img).toBe(originalImg)

    // Generate Version 2 iteratively
    await wrapper.get('[aria-label="Costume edit instructions"] textarea').setValue('Add golden crown')
    await wrapper.get('[aria-label="Edit costume submit"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Version 2'))

    await wrapper.get('[aria-label="Previous version"]').trigger('click')
    expect(wrapper.text()).toContain('Version 1')
    expect(instructions()).toBe('')
    expect((wrapper.get('[aria-label="Previous version"]').element as HTMLButtonElement).disabled).toBe(true)

    // Apply Version 1
    await wrapper.get('[aria-label="Finish generation"]').trigger('click')
    await vi.waitFor(() => expect(costume.edit).toBeNull())
    expect(costume.img).not.toBe(originalImg)
    // spx reads bitmapResolution as an integer, even when the two images have the same aspect ratio.
    expect(await costume.getSize()).toEqual({ width: 100, height: 100 })
    expect(costume.pivot).toEqual({ x: 50, y: 80 })
    expect(await toConfig(project.exportGameFiles()['assets/sprites/Fox/index.json']!)).toMatchObject({
      costumes: [{ bitmapResolution: 1, imageWidth: 100, imageHeight: 100 }]
    })

    // Global undo restores original costume image and metrics
    await state.history.undo()
    await flushPromises()
    const restoredCostume = project.sprites.find((s) => s.id === sprite.id)!.costumes.find((c) => c.id === costume.id)!
    expect(restoredCostume.img).toBe(originalImg)
    expect(restoredCostume.bitmapResolution).toBe(1)
    expect(restoredCostume.pivot).toEqual({ x: 50, y: 80 })
  })

  async function openBackdrop() {
    const { wrapper } = await mountPages('/editor/alice/First%20flight')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Stage panel"]').exists()).toBe(true), { timeout: 4000 })

    const state = wrapper.getComponent(GameEditorStateProvider).props('state')
    const { project } = state
    const originalImg = makeSvg('sky.svg', 480, 360, 'skyblue')
    const backdrop = new Backdrop('sky', originalImg, { bitmapResolution: 1, pivot: { x: 240, y: 180 } })
    project.stage.addBackdrop(backdrop)
    state.selectBackdrop(backdrop.id)

    await vi.waitFor(() => expect(wrapper.find('[aria-label="Ai edit entry"]').exists()).toBe(true))
    await wrapper.get('[aria-label="Ai edit entry"]').trigger('click')
    const submit = async (instruction: string) => {
      await wrapper.get('[aria-label="Backdrop edit instructions"] textarea').setValue(instruction)
      await wrapper.get('[aria-label="Edit backdrop submit"]').trigger('click')
    }
    return { wrapper, state, backdrop, submit }
  }

  it('edits a backdrop, discards with confirmation, and applies a new edited version', async () => {
    const { wrapper, backdrop, submit } = await openBackdrop()
    const originalImg = backdrop.img
    await submit('Make it sunset')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Version 1'))
    expect(backdrop.img).toBe(originalImg)

    await confirmDiscard(wrapper)
    await vi.waitFor(() => expect(backdrop.edit).toBeNull())
    expect(backdrop.img).toBe(originalImg)

    // Edit again and Apply
    await wrapper.get('[aria-label="Ai edit entry"]').trigger('click')
    await submit('Starry night')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Version 1'))

    await wrapper.get('[aria-label="Finish generation"]').trigger('click')
    await vi.waitFor(() => expect(backdrop.edit).toBeNull())
    expect(backdrop.img).not.toBe(originalImg)
  })

  async function openCostume() {
    const { wrapper } = await mountPages('/editor/alice/First%20flight')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Sprites panel"]').exists()).toBe(true), { timeout: 4000 })
    const state = wrapper.getComponent(GameEditorStateProvider).props('state')
    const { project } = state
    const sprite = Sprite.create('Owl', '')
    const costume = new Costume('idle', makeSvg('owl.svg', 100, 100))
    sprite.addCostume(costume)
    project.addSprite(sprite)
    state.selectCostume(sprite.id, costume.id)
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Ai edit entry"]').exists()).toBe(true))
    await wrapper.get('[aria-label="Ai edit entry"]').trigger('click')
    const submit = async (instruction: string) => {
      await wrapper.get('[aria-label="Costume edit instructions"] textarea').setValue(instruction)
      await wrapper.get('[aria-label="Edit costume submit"]').trigger('click')
    }
    const renameCostume = () =>
      state.history.doAction({ name: { en: 'Rename', zh: '重命名' } }, () => costume.setName('renamed'))
    return { wrapper, state, costume, submit, renameCostume }
  }

  function gate() {
    let open!: () => void
    const opened = new Promise<void>((resolve) => (open = resolve))
    return { open, opened }
  }

  it('keeps the draft when the user undoes while the edit task is being created', async () => {
    const { wrapper, state, submit, renameCostume } = await openCostume()
    await renameCostume()
    const creation = gate()
    const createTask = vi.mocked(api.createTask).getMockImplementation()!
    vi.mocked(api.createTask).mockImplementationOnce(async (...args) => {
      await creation.opened
      return createTask(...args)
    })

    await submit('Add a hat')
    await state.history.undo()
    creation.open()

    await vi.waitFor(() => expect(wrapper.text()).toContain('Version 1'))
  })

  it('does not drop the draft when the user undoes while it is being applied', async () => {
    const { wrapper, state, costume, submit, renameCostume } = await openCostume()
    await submit('Add a hat')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Version 1'))
    await vi.waitFor(() =>
      expect((wrapper.get('[aria-label="Finish generation"]').element as HTMLButtonElement).disabled).toBe(false)
    )
    await renameCostume()
    const measuring = gate()
    const getSize = costume.getSize.bind(costume)
    const getSizeSpy = vi.spyOn(costume, 'getSize').mockImplementationOnce(async () => {
      await measuring.opened
      return getSize()
    })

    await wrapper.get('[aria-label="Finish generation"]').trigger('click')
    await vi.waitFor(() => expect(getSizeSpy).toHaveBeenCalled())
    await state.history.undo()
    measuring.open()
    await flushPromises()

    expect(wrapper.text()).toContain('Version 1')
  })

  it('leaves focus alone when a finished draft clears its point instructions', async () => {
    const { wrapper, submit } = await openCostume()
    const release = blockFirstTask(api, TaskType.EditCostume)
    wrapper
      .getComponent(ImageEditComments)
      .vm.$emit('update:comments', [{ id: 'c1', x: 0.5, y: 0.5, content: 'Wings' }])
    await submit('')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Generating...'))
    const elsewhere = document.body.appendChild(document.createElement('input'))
    elsewhere.focus()

    release()
    await vi.waitFor(() => expect(wrapper.text()).toContain('Version 1'))
    await vi.waitFor(() => expect(wrapper.text()).not.toContain('1 local edit'))
    await flushPromises()

    expect(document.activeElement).toBe(elsewhere)
    elsewhere.remove()
  })

  it('returns focus to Local edit when the user removes the last point instruction', async () => {
    const { wrapper } = await openCostume()
    const localEdit = wrapper.get('[aria-label="Local edit tool"]')
    await localEdit.trigger('click')
    const comments = wrapper.getComponent(ImageEditComments)
    comments.vm.$emit('update:comments', [{ id: 'c1', x: 0.5, y: 0.5, content: 'Wings' }])
    await flushPromises()

    comments.vm.$emit('update:comments', [])
    await flushPromises()

    expect(document.activeElement).toBe(localEdit.element)
    expect(localEdit.attributes('aria-pressed')).toBe('false')
  })

  it('keeps point instructions when generation fails', async () => {
    const { wrapper, submit } = await openCostume()
    api.registerTaskHandler(TaskType.EditCostume, async function* () {
      yield {
        type: TaskEventType.Failed,
        data: { error: { reason: TaskErrorReason.GenerationFailed, message: 'generation error' } }
      }
    })
    wrapper
      .getComponent(ImageEditComments)
      .vm.$emit('update:comments', [{ id: 'c1', x: 0.5, y: 0.5, content: 'Wings' }])

    await submit('Add wings')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Generation failed'))

    expect(wrapper.text()).toContain('1 local edit')
    expect(
      (wrapper.get('[aria-label="Costume edit instructions"] textarea').element as HTMLTextAreaElement).value
    ).toBe('Add wings')
  })

  function findButton(wrapper: Awaited<ReturnType<typeof openCostume>>['wrapper'], text: string) {
    return wrapper.findAll('button').find((b) => b.text() === text)
  }

  it('shows the failure when the edit cannot start and returns via Back', async () => {
    const { wrapper, submit } = await openCostume()
    vi.mocked(api.createTask).mockRejectedValueOnce(new Error('backend unavailable'))

    await submit('Add wings')
    await vi.waitFor(() => expect(findButton(wrapper, 'Back')).toBeDefined())
    expect(wrapper.find('[aria-label="Previous version"]').exists()).toBe(false)
    await findButton(wrapper, 'Back')!.trigger('click')

    expect(findButton(wrapper, 'Back')).toBeUndefined()
  })

  it('shows the version bar once the edit task is created', async () => {
    const { wrapper, submit } = await openCostume()
    const release = blockFirstTask(api, TaskType.EditCostume)
    const creation = gate()
    const createTask = vi.mocked(api.createTask).getMockImplementation()!
    vi.mocked(api.createTask).mockImplementationOnce(async (...args) => {
      await creation.opened
      return createTask(...args)
    })

    await submit('Add a hat')
    await vi.waitFor(() => expect(api.createTask).toHaveBeenCalled())
    expect(wrapper.find('[aria-label="Previous version"]').exists()).toBe(false)

    creation.open()
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Previous version"]').exists()).toBe(true))
    expect(wrapper.text()).toContain('Generating...')
    release()
  })

  it('labels a draft cancelled by removing its costume as not generated after Undo', async () => {
    const { wrapper, state, costume, submit } = await openCostume()
    const sprite = costume.parent as Sprite
    sprite.addCostume(new Costume('walk', makeSvg('walk.svg', 100, 100)))
    const release = blockFirstTask(api, TaskType.EditCostume)
    await submit('Add a hat')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Generating...'))

    await wrapper.get('[aria-label="Costumes management"] [aria-label="Options button"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Remove"]').exists()).toBe(true))
    await wrapper.get('[aria-label="Remove"]').trigger('click')
    await vi.waitFor(() => expect(sprite.costumes).toHaveLength(1))
    release()
    await state.history.undo()
    state.selectCostume(sprite.id, costume.id)

    await vi.waitFor(() => expect(wrapper.text()).toContain('Not generated'))
  })

  async function confirmDiscard(wrapper: Awaited<ReturnType<typeof openCostume>>['wrapper']) {
    await wrapper.get('[aria-label="Discard results"]').trigger('click')
    await vi.waitFor(() => {
      const confirm = Array.from(document.body.querySelectorAll('button')).find(
        (b) => b.textContent?.trim() === 'Discard changes'
      )
      expect(confirm).toBeDefined()
      confirm!.click()
    })
  }

  it('drops an edit whose source draft was undone away while it was being created', async () => {
    const { wrapper, state, costume, submit } = await openCostume()
    await submit('Add a hat')
    await vi.waitFor(() =>
      expect((wrapper.get('[aria-label="Finish generation"]').element as HTMLButtonElement).disabled).toBe(false)
    )
    await confirmDiscard(wrapper)
    await vi.waitFor(() => expect(costume.edit).toBeNull())
    await wrapper.get('[aria-label="Ai edit entry"]').trigger('click')
    const creation = gate()
    const createTask = vi.mocked(api.createTask).getMockImplementation()!
    vi.mocked(api.createTask).mockImplementationOnce(async (...args) => {
      await creation.opened
      return createTask(...args)
    })

    await submit('Add wings')
    await vi.waitFor(() => expect(api.createTask).toHaveBeenCalledTimes(2))
    await state.history.undo()
    creation.open()
    await vi.waitFor(() => expect(api.cancelTask).toHaveBeenCalledTimes(1))
    await flushPromises()

    const live = (state.project.sprites.at(-1) as Sprite).costumes[0]
    expect(live.edit!.items.map((v) => v.instruction)).toEqual(['Add a hat'])
  })

  it('shows the point markers again when the user picks Local edit on a failed draft', async () => {
    const { wrapper, costume, submit } = await openCostume()
    await submit('Add a hat')
    await vi.waitFor(() =>
      expect((wrapper.get('[aria-label="Finish generation"]').element as HTMLButtonElement).disabled).toBe(false)
    )
    const hatted = wrapper.getComponent(ImageEditComments).props('image')
    api.registerTaskHandler(TaskType.EditCostume, async function* () {
      yield {
        type: TaskEventType.Failed,
        data: { error: { reason: TaskErrorReason.GenerationFailed, message: 'generation error' } }
      }
    })
    wrapper
      .getComponent(ImageEditComments)
      .vm.$emit('update:comments', [{ id: 'c1', x: 0.5, y: 0.5, content: 'Wings' }])
    await submit('Add wings')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Generation failed'))

    await wrapper.get('[aria-label="Local edit tool"]').trigger('click')

    const overlay = wrapper.findComponent(ImageEditComments)
    expect(overlay.exists()).toBe(true)
    expect(overlay.props('visible')).toBe(true)
    expect(hatted).not.toBe(costume.img)
    expect(overlay.props('image')).toBe(hatted)
  })

  it('cancels the edit task of a costume removed by grouping it into an animation', async () => {
    const { wrapper, costume, submit } = await openCostume()
    const sprite = costume.parent as Sprite
    sprite.addCostume(new Costume('walk', makeSvg('walk.svg', 100, 100)))
    const release = blockFirstTask(api, TaskType.EditCostume)
    await submit('Add a hat')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Generating...'))
    const click = async (selector: string) => {
      await vi.waitFor(() => expect(wrapper.find(selector).exists()).toBe(true))
      await wrapper.get(selector).trigger('click')
    }

    await click('[aria-label="Animations tab"]')
    await click('[aria-label="Add animation"]')
    await click('[aria-label="Group costumes option"]')
    await click('[aria-label="Group costumes modal"] [title="idle"]')
    await click('[aria-label="Add animation button"]')

    await vi.waitFor(() => expect(sprite.animations).toHaveLength(1))
    expect(api.cancelTask).toHaveBeenCalledTimes(1)
    release()
  })

  it('offers Retry on the image when applying fails', async () => {
    const { wrapper, costume, submit } = await openCostume()
    await submit('Add a hat')
    await vi.waitFor(() =>
      expect((wrapper.get('[aria-label="Finish generation"]').element as HTMLButtonElement).disabled).toBe(false)
    )
    vi.spyOn(costume, 'getSize').mockRejectedValueOnce(new Error('broken image'))

    await wrapper.get('[aria-label="Finish generation"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Failed to apply costume'))
    await findButton(wrapper, 'Retry')!.trigger('click')

    await vi.waitFor(() => expect(costume.edit).toBeNull())
  })

  async function openDraftWithSibling() {
    const opened = await openCostume()
    const { wrapper, state, costume, submit } = opened
    const sprite = costume.parent as Sprite
    const sibling = new Costume('walk', makeSvg('walk.svg', 100, 100))
    sprite.addCostume(sibling)
    await submit('Add a hat')
    await vi.waitFor(() =>
      expect((wrapper.get('[aria-label="Finish generation"]').element as HTMLButtonElement).disabled).toBe(false)
    )
    const switchAway = async () => {
      state.selectCostume(sprite.id, sibling.id)
      await flushPromises()
    }
    const switchBack = async () => {
      state.selectCostume(sprite.id, costume.id)
      await flushPromises()
    }
    const loadingItems = () =>
      wrapper.findAll('[aria-label="Costumes management"] .ui-block-item-loading').map((item) => item.text())
    return { ...opened, switchAway, switchBack, loadingItems }
  }

  it('keeps applying while the user looks at another costume', async () => {
    const { wrapper, costume, switchAway, switchBack, loadingItems } = await openDraftWithSibling()
    const measuring = gate()
    const getSize = costume.getSize.bind(costume)
    vi.spyOn(costume, 'getSize').mockImplementationOnce(async () => {
      await measuring.opened
      return getSize()
    })
    await wrapper.get('[aria-label="Finish generation"]').trigger('click')

    await switchAway()
    await switchBack()

    expect((wrapper.get('[aria-label="Discard results"]').element as HTMLButtonElement).disabled).toBe(true)
    expect(loadingItems()).toEqual([costume.name])
    measuring.open()
    await vi.waitFor(() => expect(costume.edit).toBeNull())
    expect(loadingItems()).toEqual([])
  })

  it('shows an apply failure that happened while the user was away', async () => {
    const { wrapper, costume, switchAway, switchBack } = await openDraftWithSibling()
    const measuring = gate()
    vi.spyOn(costume, 'getSize').mockImplementationOnce(async () => {
      await measuring.opened
      throw new Error('broken image')
    })
    await wrapper.get('[aria-label="Finish generation"]').trigger('click')

    await switchAway()
    measuring.open()
    await flushPromises()
    await switchBack()

    expect(wrapper.text()).toContain('Failed to apply costume')
    await findButton(wrapper, 'Retry')!.trigger('click')
    await vi.waitFor(() => expect(costume.edit).toBeNull())
  })

  it('restores the draft without a stale apply failure when undoing Discard', async () => {
    const { wrapper, state, costume, submit } = await openCostume()
    await submit('Add a hat')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Version 1'))
    vi.spyOn(costume, 'getSize').mockRejectedValueOnce(new Error('broken image'))
    await wrapper.get('[aria-label="Finish generation"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Failed to apply costume'))

    await confirmDiscard(wrapper)
    await vi.waitFor(() => expect(costume.edit).toBeNull())
    await state.history.undo()
    await vi.waitFor(() => expect(wrapper.text()).toContain('Version 1'))
    expect(wrapper.text()).not.toContain('Failed to apply costume')
  })

  it('drops the apply failure once the user generates again', async () => {
    const { wrapper, costume, submit } = await openCostume()
    await submit('Add a hat')
    await vi.waitFor(() =>
      expect((wrapper.get('[aria-label="Finish generation"]').element as HTMLButtonElement).disabled).toBe(false)
    )
    vi.spyOn(costume, 'getSize').mockRejectedValueOnce(new Error('broken image'))
    await wrapper.get('[aria-label="Finish generation"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Failed to apply costume'))
    vi.mocked(api.createTask).mockRejectedValueOnce(new Error('backend unavailable'))

    await submit('Add wings')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Generation failed'))
    await findButton(wrapper, 'Back')!.trigger('click')

    expect(wrapper.text()).not.toContain('Failed to apply costume')
  })

  it('rejects a pending edit if undo restores a different original with no drafts', async () => {
    const { wrapper, state, costume, submit } = await openCostume()
    await submit('red hat')
    const apply = () => wrapper.get('[aria-label="Finish generation"]')
    await vi.waitFor(() => expect((apply().element as HTMLButtonElement).disabled).toBe(false))
    await apply().trigger('click')
    await vi.waitFor(() => expect(costume.edit).toBeNull())
    expect(costume.img.name).toMatch(/edited/)
    await wrapper.get('[aria-label="Ai edit entry"]').trigger('click')
    const creation = gate()
    const createTask = vi.mocked(api.createTask).getMockImplementation()!
    vi.mocked(api.createTask).mockImplementationOnce(async (...args) => {
      await creation.opened
      return createTask(...args)
    })
    await submit('turn the hat blue')
    await vi.waitFor(() => expect(api.createTask).toHaveBeenCalledTimes(2))
    await state.history.undo()
    await state.history.undo()
    const live = state.project.sprites.at(-1)!.costumes[0]
    expect(live.img.name).toBe('owl.svg')
    expect(live.edit).toBeNull()
    creation.open()
    await vi.waitFor(() => expect(live.edit != null || vi.mocked(api.cancelTask).mock.calls.length > 0).toBe(true))
    expect(api.cancelTask).toHaveBeenCalledTimes(1)
    expect(live.edit).toBeNull()
    expect(state.history.getRedoAction()).not.toBeNull()
  })

  it('keeps Apply disabled until a newly created task is recorded in history', async () => {
    const { wrapper, state, costume, submit } = await openCostume()
    await submit('red hat')
    const apply = () => wrapper.get('[aria-label="Finish generation"]')
    await vi.waitFor(() => expect((apply().element as HTMLButtonElement).disabled).toBe(false))
    const v1 = state.genState.getEditMedia(costume)
    // Hold the project lock as a concurrent project export would.
    const unlock = await state.project.mutex.lock()
    const release = blockFirstTask(api, TaskType.EditCostume)
    try {
      await submit('new crown')
      await vi.waitFor(() => expect(api.createTask).toHaveBeenCalledTimes(2))
      await flushPromises()
      expect((apply().element as HTMLButtonElement).disabled).toBe(true)
    } finally {
      unlock()
      await flushPromises()
      release()
    }
    await flushPromises()
    expect(costume.img).not.toBe(v1)
    expect(costume.edit?.current?.instruction).toBe('new crown')
  })

  it('shows the retry source for local edits after undo restores a cancelled second draft', async () => {
    const { wrapper, state, costume, submit } = await openCostume()
    const sprite = costume.parent as Sprite
    sprite.addCostume(new Costume('walk', makeSvg('walk.svg', 100, 100)))
    await submit('red hat')
    await vi.waitFor(() =>
      expect((wrapper.get('[aria-label="Finish generation"]').element as HTMLButtonElement).disabled).toBe(false)
    )
    const v1 = state.genState.getEditMedia(costume)
    const release = blockFirstTask(api, TaskType.EditCostume)
    await submit('turn the hat blue')
    await vi.waitFor(() => expect(costume.edit?.items).toHaveLength(2))
    await vi.waitFor(() => expect(wrapper.text()).toContain('Generating...'))
    await wrapper.get('[aria-label="Costumes management"] [aria-label="Options button"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Remove"]').exists()).toBe(true))
    await wrapper.get('[aria-label="Remove"]').trigger('click')
    await vi.waitFor(() => expect(sprite.costumes).toHaveLength(1))
    release()
    await state.history.undo()
    state.selectCostume(sprite.id, costume.id)
    await vi.waitFor(() => expect(wrapper.text()).toContain('Not generated'))
    await wrapper.get('[aria-label="Local edit tool"]').trigger('click')
    const live = state.project.sprites.at(-1)!.costumes[0]
    const shown = wrapper.getComponent(ImageEditComments).props('image')
    expect(state.genState.getEditSource(live).result).toBe(v1)
    expect(shown?.name).toEqual(v1?.name)
  })

  it('lets a remix author edit the original when an inherited draft is inaccessible', async () => {
    const { wrapper, costume } = await openCostume()
    api.injectErrorOnce(
      'subscribeTaskEvents',
      new ApiException(ApiExceptionCode.errorNotFound, 'task not found', {
        req: new Request('https://example.com/aigc/tasks/456/events')
      })
    )
    costume.setEdit(new GenVersions([{ taskId: '456', instruction: 'Add a hat', comments: [] }], 0))
    const submit = wrapper.get('[aria-label="Edit costume submit"]')
    await vi.waitFor(() => expect((submit.element as HTMLButtonElement).disabled).toBe(false))
    expect(findButton(wrapper, 'Retry')).toBeUndefined()
    expect(api.createTask).not.toHaveBeenCalled()
    await submit.trigger('click')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Version 1'))
    expect(api.createTask).toHaveBeenCalledWith(
      TaskType.EditCostume,
      { imageUrl: 'kodo://mock-bucket/owl.png', instruction: 'Add a hat' },
      expect.any(AbortSignal)
    )
    expect(costume.edit!.items).toHaveLength(1)
    expect(costume.edit!.current!.taskId).not.toBe('456')
  })

  it('counts trimmed edit instructions in code points before submission', async () => {
    const { wrapper } = await openCostume()
    const input = wrapper.get('[aria-label="Costume edit instructions"] textarea')
    const submit = wrapper.get('[aria-label="Edit costume submit"]')
    const limit = '🎨'.repeat(2000)
    await input.setValue(limit + 'a')
    expect((submit.element as HTMLButtonElement).disabled).toBe(true)
    expect(wrapper.text()).toContain('2001/2000')
    await input.setValue(' ' + limit + ' ')
    expect((submit.element as HTMLButtonElement).disabled).toBe(false)
    await submit.trigger('click')
    await vi.waitFor(() =>
      expect(api.createTask).toHaveBeenCalledWith(
        TaskType.EditCostume,
        expect.objectContaining({ instruction: limit }),
        expect.any(AbortSignal)
      )
    )
  })

  it('limits local instructions to 500 code points and 20 editable markers', async () => {
    const image = new Image()
    Object.defineProperties(image, { naturalWidth: { value: 100 }, naturalHeight: { value: 100 } })
    vi.spyOn(imgRendering, 'useRenderableImage').mockReturnValue([ref(image), computed(() => false)])
    vi.spyOn(dom, 'useContentSize').mockReturnValue(ref({ width: 100, height: 100 }))
    const { wrapper } = await openCostume()
    await wrapper.get('[aria-label="Local edit tool"]').trigger('click')
    const overlay = wrapper.getComponent(ImageEditComments)
    overlay.vm.$emit(
      'update:comments',
      Array.from({ length: 19 }, (_, i) => ({
        id: String(i),
        x: i / 20,
        y: 0.5,
        content: 'Blue'
      }))
    )
    await flushPromises()
    const canvas = wrapper.get<HTMLButtonElement>('[aria-label="Local edit canvas"]')
    vi.spyOn(canvas.element, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 100))
    await canvas.trigger('click')
    const input = new DOMWrapper(document.querySelector<HTMLInputElement>('[aria-label="Local edit instruction"]')!)
    const confirm = document.querySelector<HTMLButtonElement>('[aria-label="Confirm local edit"]')!
    const limit = '🎨'.repeat(500)
    await input.setValue(limit + 'a')
    expect(confirm.disabled).toBe(true)
    expect(document.body.textContent).toContain('501/500')
    await input.setValue(' ' + limit + ' ')
    confirm.click()
    await flushPromises()
    expect(overlay.props('comments')).toHaveLength(20)
    expect(overlay.props('comments')[19].content).toBe(limit)
    expect(canvas.element.disabled).toBe(true)
    await wrapper.get('[aria-label="Local edit marker"]').trigger('click')
    const edit = new DOMWrapper(
      document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Local edit instruction"]')!
    )
    await edit.setValue('Green')
    document.querySelector<HTMLButtonElement>('[aria-label="Save local edit"]')!.click()
    await flushPromises()
    expect(overlay.props('comments')[0].content).toBe('Green')
  })

  it('retries an interrupted subscription without starting another paid edit', async () => {
    const { wrapper, costume, submit } = await openCostume()
    api.injectErrorOnce('subscribeTaskEvents', new TypeError('connection lost'))
    await submit('add a hat')
    await vi.waitFor(() => expect(findButton(wrapper, 'Retry')).toBeDefined())
    expect((wrapper.get('[aria-label="Edit costume submit"]').element as HTMLButtonElement).disabled).toBe(true)
    await findButton(wrapper, 'Retry')!.trigger('click')
    await vi.waitFor(() =>
      expect((wrapper.get('[aria-label="Finish generation"]').element as HTMLButtonElement).disabled).toBe(false)
    )
    expect(api.createTask).toHaveBeenCalledTimes(1)
    expect(costume.edit?.items).toHaveLength(1)
  })

  it.each(['edit', 'apply', 'discard'] as const)('drops a queued backdrop %s on sign-out', async (op) => {
    const { wrapper, state, backdrop, submit } = await openBackdrop()
    const apply = () => wrapper.get('[aria-label="Finish generation"]')
    if (op !== 'edit') {
      await submit('Make it sunset')
      await vi.waitFor(() => expect((apply().element as HTMLButtonElement).disabled).toBe(false))
    }
    const original = backdrop.img
    const draft = backdrop.edit
    const previous = state.history.getUndoAction()
    const run = vi.spyOn(state.history, 'doAction')
    const unlock = await state.project.mutex.lock()
    try {
      if (op === 'edit') await submit('Make it sunset')
      else if (op === 'apply') await apply().trigger('click')
      else await confirmDiscard(wrapper)
      await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1))
      localStorage.removeItem('builder-user')
      window.dispatchEvent(new StorageEvent('storage', { key: 'builder-user' }))
      await vi.waitFor(() => expect(state.genState.isDisposed).toBe(true))
    } finally {
      unlock()
    }
    await flushPromises()
    expect(state.history.getUndoAction()).toBe(previous)
    expect(backdrop.img).toBe(original)
    expect(backdrop.edit).toBe(draft)
    if (op === 'edit') expect(api.cancelTask).toHaveBeenCalledTimes(1)
  })
})
