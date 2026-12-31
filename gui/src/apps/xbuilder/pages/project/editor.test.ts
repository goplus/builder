import { readFileSync } from 'node:fs'
import Sortable from 'sortablejs'
import { describe, expect, it, vi } from 'vitest'
// Register page-test mocks before loading modules that use them.
import { setupPageTests, mountPages, signIn, makeAsset, makeProject } from '@/apps/xbuilder/pages/test'
import * as aigcApis from '@/apis/aigc'
import { TaskStatus, TaskType } from '@/apis/aigc'
import { ApiException, ApiExceptionCode } from '@/apis/common/exception'
import { AssetType } from '@/apis/asset'
import * as assetApis from '@/apis/asset'
import { getProject, isProjectNameTaken, ProjectType, updateProject, Visibility } from '@/apis/project'
import * as projectApis from '@/apis/project'
import * as releaseApis from '@/apis/project-release'
import { cloudHelpers } from '@/models/common/cloud'
import * as cloud from '@/models/common/cloud'
import { toText } from '@/models/common/file'
import { Task } from '@/models/game/gen/common'
import { SpriteGen } from '@/models/game/gen/sprite-gen'
import { Sprite } from '@/models/game/sprite'
import { UICardHeader } from '@/components/ui'
import GameEditorStateProvider from '@/components/editor/game/GameEditorStateProvider.vue'
import { EditMode } from '@/components/editor/game/editor-state'
import EditorPreview from '@/components/editor/game/preview/EditorPreview.vue'

vi.mock('@/apis/aigc', { spy: true })

describe('editor', () => {
  setupPageTests()

  it('keeps Run in the preview header and hides Publish for signed-out visitors', async () => {
    const { wrapper } = await mountPages('/editor/alice/First%20flight')
    await vi.waitFor(() => expect(wrapper.findComponent(EditorPreview).exists()).toBe(true), { timeout: 4000 })
    const previewHeader = wrapper.getComponent(EditorPreview).getComponent(UICardHeader)
    expect(previewHeader.find('[aria-label="Run button"]').exists()).toBe(true)
    expect(wrapper.find('nav [aria-label="Publish button"]').exists()).toBe(false)
  })

  it('keeps only sprite cards in the sortable list when an empty panel gains sprites', async () => {
    const { wrapper } = await mountPages('/editor/alice/First%20flight')
    await vi.waitFor(() => expect(wrapper.text()).toContain('Click + to add sprite'), { timeout: 4000 })
    const project = wrapper.getComponent(GameEditorStateProvider).props('state').project
    for (const name of ['Cat', 'Dog', 'Bird']) project.addSprite(new Sprite(name))

    const cards = () => wrapper.findAll('[aria-label^="Sprite item "]')
    await vi.waitFor(() => expect(cards()).toHaveLength(3))
    const list = cards()[0].element.parentElement!
    expect(Array.from(list.children)).toEqual(cards().map((card) => card.element))
    const sortable = Sortable.get(list)!
    sortable.option('onEnd')!.call(sortable, { oldDraggableIndex: 2, newDraggableIndex: 0 } as Sortable.SortableEvent)
    await vi.waitFor(() => expect(cards().map((card) => card.text())).toEqual(['Bird', 'Cat', 'Dog']))
  })

  it('opens the existing publish dialog from the navbar for the project owner', async () => {
    await signIn()
    const { wrapper } = await mountPages('/editor/alice/First%20flight')
    await vi.waitFor(() => expect(wrapper.find('nav [aria-label="Publish button"]').exists()).toBe(true))
    expect(wrapper.get('[aria-label="Editor preview"]').find('[aria-label="Publish button"]').exists()).toBe(false)
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    window.dispatchEvent(new Event('offline'))
    await vi.waitFor(() =>
      expect(wrapper.get('nav [aria-label="Publish button"]').element).toHaveProperty('disabled', true)
    )
    online.mockReturnValue(true)
    window.dispatchEvent(new Event('online'))
    await vi.waitFor(() =>
      expect(wrapper.get('nav [aria-label="Publish button"]').element).toHaveProperty('disabled', false)
    )
    await wrapper.get('nav [aria-label="Publish button"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Project publish modal"]').exists()).toBe(true))
    await wrapper.get('[aria-label="Project publish modal"] [aria-label="Cancel button"]').trigger('click')
  })

  it('opens the publish dialog when the owner clicks Publish on the project details page', async () => {
    await signIn()
    vi.mocked(getProject).mockResolvedValue({ ...makeProject('First flight'), visibility: Visibility.Private })
    const { wrapper, router } = await mountPages('/project/alice/First%20flight')
    const publish = '[aria-label="Publish button"]'
    await vi.waitFor(() => expect(wrapper.find(publish).exists()).toBe(true), { timeout: 4000 })
    await wrapper.get(publish).trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Project publish modal"]').exists()).toBe(true), {
      timeout: 4000
    })
    expect(router.currentRoute.value.query.publish).toBeUndefined()
  })

  it.each(['', '/stage/code'])('scopes ?publish to the editor with initial path "%s"', async (path) => {
    await signIn()
    const { wrapper, router } = await mountPages(`/editor/alice/First%20flight${path}?publish&old=1#section`)
    const dialog = () => wrapper.find('[aria-label="Project publish modal"]')
    await vi.waitFor(() => expect(dialog().exists()).toBe(true), { timeout: 4000 })
    expect(wrapper.getComponent(GameEditorStateProvider).props('state').publishRequested).toBe(false)
    expect(router.currentRoute.value.query).toEqual({ old: '1' })
    expect(router.currentRoute.value.hash).toBe('#section')
    expect(router.currentRoute.value.params.inEditorPath).not.toHaveLength(0)

    await router.push('/explore?tab=hot')
    await vi.waitFor(() => expect(dialog().exists()).toBe(false))
    expect(router.currentRoute.value.fullPath).toBe('/explore?tab=hot')
  })

  it('keeps Publish available to the owner in Simple Mode and during a run', async () => {
    await signIn()
    const { wrapper } = await mountPages('/editor/alice/First%20flight')
    await vi.waitFor(() => expect(wrapper.find('nav [aria-label="Editor mode menu"]').exists()).toBe(true))
    const state = wrapper.getComponent(GameEditorStateProvider).props('state')
    state.selectEditMode(EditMode.Simple)
    await vi.waitFor(() => expect(wrapper.find('nav [aria-label="Editor mode menu"]').exists()).toBe(false))
    expect(wrapper.get('nav [aria-label="Publish button"]').element).toHaveProperty('disabled', false)
    state.runtime.setRunning({ mode: 'debug', initializing: false }, 'test-files-hash')
    await wrapper.vm.$nextTick()
    expect(wrapper.get('nav [aria-label="Publish button"]').element).toHaveProperty('disabled', false)
  })

  it('saves edits made during a rename before loading the new project route', async () => {
    await signIn()
    vi.mocked(isProjectNameTaken).mockResolvedValue(false)
    let stored = makeProject('First flight')
    vi.mocked(getProject).mockImplementation(async () => stored)

    const save = vi.spyOn(cloudHelpers, 'save').mockImplementation(async ({ metadata, files }) => {
      const main = files['main.spx']
      if (main == null) throw new Error('Expected the stage code')
      expect(metadata).toMatchObject({ name: 'flight', revision: 2 })
      stored = {
        ...stored,
        revision: 3,
        files: { 'main.spx': `data:text/plain,${encodeURIComponent(await toText(main))}` }
      }
      const { files: _files, thumbnail: _thumbnail, ...savedMetadata } = stored
      return { metadata: { ...savedMetadata, thumbnail: null }, files }
    })

    const { wrapper, router } = await mountPages('/editor/alice/First%20flight')
    const getEditor = () => wrapper.getComponent(GameEditorStateProvider).props('state')
    await vi.waitFor(() => expect(getEditor().project.revision).toBe(1), { timeout: 4000 })
    const editor = getEditor()
    const code = 'onStart => {\n  println("during rename")\n}\n'
    vi.mocked(updateProject).mockImplementationOnce(async () => {
      editor.project.stage.setCode(code)
      stored = { ...stored, name: 'flight', revision: 2 }
      return stored
    })
    await wrapper.get('[aria-label="Project menu"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('.ui-menu-item').exists()).toBe(true))
    await wrapper
      .findAll('.ui-menu-item')
      .find((item) => item.text() === 'Modify project name')!
      .trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Project name warning modal"]').exists()).toBe(true))
    await wrapper.get('[aria-label="Project name warning modal"] button').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Project name modal"]').exists()).toBe(true))
    const rename = wrapper.get('[aria-label="Project name modal"]')
    await rename.get('[aria-label="Project name input"] input').setValue('flight')
    await rename.get('form').trigger('submit')
    await vi.waitFor(() =>
      expect(updateProject).toHaveBeenCalledWith('alice', 'First flight', { name: 'flight', expectedRevision: 1 })
    )

    await vi.waitFor(() => expect(router.currentRoute.value.params.projectNameInput).toBe('flight'))
    await vi.waitFor(() => expect(getEditor().project.revision).toBe(3))
    expect(getEditor().project.stage.code).toBe(code)
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('confirms unfinished asset drafts before publishing and keeps them in the published project', async () => {
    await signIn()
    let stored = { ...makeProject('First flight'), visibility: Visibility.Private }
    vi.mocked(projectApis.getProject).mockImplementation(async () => stored)
    vi.mocked(projectApis.updateProject).mockImplementation(async (_owner, _name, params) => {
      stored = { ...stored, ...params, revision: stored.revision + 1 }
      return stored
    })
    const save = vi.spyOn(cloudHelpers, 'save').mockImplementation(async ({ metadata, files }) => {
      const storedFiles: Record<string, string> = {}
      for (const [path, file] of Object.entries(files)) {
        if (file == null || path.startsWith('assets/fonts/')) continue
        const url = `data:${file.type || 'application/octet-stream'},${encodeURIComponent(await toText(file))}`
        file.meta.universalUrl = url
        storedFiles[path] = url
      }
      stored = { ...stored, revision: (metadata.revision ?? stored.revision) + 1, files: storedFiles }
      const { files: _files, thumbnail: _thumbnail, ...savedMetadata } = stored
      return { metadata: { ...savedMetadata, thumbnail: metadata.thumbnail ?? null }, files }
    })
    vi.mocked(releaseApis.createProjectRelease).mockImplementation(async (_owner, _name, params) => {
      stored = { ...stored, releaseCount: stored.releaseCount + 1, revision: stored.revision + 1 }
      return {
        id: 'rel-1',
        projectFullName: 'alice/First flight',
        name: params.name,
        description: params.description,
        files: { ...stored.files },
        thumbnail: stored.thumbnail,
        projectRevision: stored.revision,
        remixCount: 0,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z'
      }
    })

    const { wrapper } = await mountPages('/editor/alice/First%20flight')
    const getEditor = () => wrapper.getComponent(GameEditorStateProvider).props('state')
    await vi.waitFor(() => expect(getEditor().project.revision).toBe(1), { timeout: 4000 })
    const editor = getEditor()

    editor.project.addSpriteGen(
      new SpriteGen(editor.project, {
        settings: { name: 'Hero', description: 'Brave knight' },
        genImagesTask: new Task(TaskType.GenerateCostume, {
          id: 'task-hero-1',
          type: TaskType.GenerateCostume,
          status: TaskStatus.Processing,
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z'
        })
      })
    )
    await vi.waitFor(() => expect(editor.editing.dirty).toBe(true))
    await editor.editing.flushSaving()
    expect(Object.keys(stored.files)).toContain('assets/sprite-gens/Hero/index.json')

    async function clickPublish() {
      await wrapper.get('[aria-label="Project menu"]').trigger('click')
      await vi.waitFor(() => expect(document.body.textContent).toContain('Publish project...'))
      const item = Array.from(document.body.querySelectorAll('.ui-menu-item')).find((el) =>
        el.textContent?.includes('Publish project...')
      ) as HTMLElement
      item.click()
      await vi.waitFor(() =>
        expect(document.body.textContent).toContain('Continue publishing before finishing asset generation?')
      )
    }
    function clickDialogButton(label: string) {
      const btn = Array.from(document.body.querySelectorAll('button')).find(
        (el) => el.textContent?.trim() === label
      ) as HTMLElement
      btn.click()
    }

    // Cancelling stops before opening the publish modal.
    await clickPublish()
    clickDialogButton('Cancel')
    await vi.waitFor(() =>
      expect(document.body.textContent).not.toContain('Continue publishing before finishing asset generation?')
    )
    expect(releaseApis.createProjectRelease).not.toHaveBeenCalled()

    // Continuing publishes and preserves drafts in cloud.
    await clickPublish()
    clickDialogButton('Continue')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Project publish modal"]').exists()).toBe(true))
    await wrapper.get('[aria-label="Project publish modal"] form').trigger('submit')

    await vi.waitFor(() => expect(editor.project.revision).toBe(5))
    expect(save).toHaveBeenCalledTimes(2)
    expect(Object.keys(stored.files)).toContain('assets/sprite-gens/Hero/index.json')
    wrapper.unmount()

    // Signed-in non-owner gets 404 on task restore: sees interrupted message without dirtying the project.
    vi.mocked(aigcApis.subscribeTaskEvents).mockImplementationOnce(async function* () {
      await Promise.resolve()
      throw new ApiException(ApiExceptionCode.errorNotFound, 'task not found', {
        req: new Request('https://example.com/aigc/tasks/task-hero-1/events')
      })
    })
    await signIn({}, 'bob')
    const { wrapper: viewerWrapper } = await mountPages('/editor/alice/First%20flight')
    const getViewerEditor = () => viewerWrapper.getComponent(GameEditorStateProvider).props('state')
    await vi.waitFor(() =>
      expect(viewerWrapper.find('[aria-label="Sprites panel"] [title="Hero"]').exists()).toBe(true)
    )
    await vi.waitFor(() => expect(getViewerEditor().project.spriteGens[0].imagesGenState.status).toBe('failed'))
    expect(getViewerEditor().project.spriteGens[0].imagesGenState.error?.userMessage?.en).toBe(
      'Could not continue to generate sprite images. Please try again.'
    )
    expect(getViewerEditor().editing.dirty).toBe(false)
    viewerWrapper.unmount()

    // Signed-out visitor gets 401 on task restore: sees interrupted message without dirtying the project.
    vi.mocked(aigcApis.subscribeTaskEvents).mockImplementationOnce(async function* () {
      await Promise.resolve()
      throw new ApiException(ApiExceptionCode.errorUnauthorized, 'unauthorized', {
        req: new Request('https://example.com/aigc/tasks/task-hero-1/events')
      })
    })
    localStorage.removeItem('builder-user')
    const { wrapper: guestWrapper } = await mountPages('/editor/alice/First%20flight')
    const getGuestEditor = () => guestWrapper.getComponent(GameEditorStateProvider).props('state')
    await vi.waitFor(() => expect(guestWrapper.find('[aria-label="Sprites panel"] [title="Hero"]').exists()).toBe(true))
    await vi.waitFor(() => expect(getGuestEditor().project.spriteGens[0].imagesGenState.status).toBe('failed'))
    expect(getGuestEditor().project.spriteGens[0].imagesGenState.error?.userMessage?.en).toBe(
      'Could not continue to generate sprite images. Please try again.'
    )
    expect(getGuestEditor().editing.dirty).toBe(false)
  })

  it('opens the editor and creates, edits and manages a monitor', async () => {
    const { wrapper } = await mountPages('/editor/alice/First%20flight')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Stage overview"]').exists()).toBe(true), { timeout: 4000 })
    await wrapper.get('[aria-label="Stage overview"]').trigger('click')
    await wrapper.get('[aria-label="Sounds tab"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.text()).toContain('No sounds'))
    await wrapper.get('[aria-label="Widgets tab"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.text()).toContain('No widgets'))
    await wrapper.get('[aria-label="Add monitor button"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Label input"] input').exists()).toBe(true))
    await wrapper.get('[aria-label="Label input"] input').setValue('Score')
    const project = wrapper.getComponent(GameEditorStateProvider).props('state').project
    await vi.waitFor(() => expect(project.stage.widgets[0].label).toBe('Score'))
    await wrapper.get('[aria-label="Widgets management"] [aria-label="Options button"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Visibility control"]').exists()).toBe(true))
    await wrapper
      .findAll('[aria-label="Visibility control"]')
      .find((control) => control.text() === 'Hide Widget')!
      .trigger('click')
    await vi.waitFor(() => expect(project.stage.widgets[0].visible).toBe(false))
    await wrapper.get('[aria-label="Widgets management"] [aria-label="Options button"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Duplicate"]').exists()).toBe(true))
    await wrapper.get('[aria-label="Duplicate"]').trigger('click')
    await vi.waitFor(() => expect(project.stage.widgets).toHaveLength(2))
    expect(project.stage.widgets[1].label).toBe('Score')
    await wrapper.get('[aria-label="Widgets management"] [aria-label="Options button"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Remove"]').exists()).toBe(true))
    await wrapper.get('[aria-label="Remove"]').trigger('click')
    await vi.waitFor(() => expect(project.stage.widgets).toHaveLength(1))
    await wrapper.get('[aria-label="Widgets management"] [aria-label="Options button"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Rename"]').exists()).toBe(true))
    await wrapper.get('[aria-label="Rename"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Rename modal"]').exists()).toBe(true))
    const rename = wrapper.get('[aria-label="Rename modal"]')
    await rename.get('[aria-label="Name input"] input').setValue('ScoreDisplay')
    await rename.get('form').trigger('submit')
    await vi.waitFor(() => expect(project.stage.widgets[0].name).toBe('ScoreDisplay'))
  })

  it('saves a sprite to the account library privately unless the creator opts into sharing', async () => {
    await signIn()
    const asset = { ...makeAsset('Hero', AssetType.Sprite, {}), visibility: Visibility.Private }
    const saveFiles = vi
      .spyOn(cloud, 'saveFiles')
      .mockResolvedValue({ fileCollection: asset.files, fileCollectionHash: asset.filesHash })
    vi.mocked(assetApis.listSignedInUserAssets).mockResolvedValue({ total: 0, data: [] })
    vi.mocked(assetApis.addAsset).mockResolvedValue(asset)
    const { wrapper } = await mountPages('/editor/alice/First%20flight')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Sprites panel"]').exists()).toBe(true), { timeout: 4000 })
    const project = wrapper.getComponent(GameEditorStateProvider).props('state').project
    project.addSprite(new Sprite('Hero'))
    await wrapper.vm.$nextTick()
    await wrapper.get('[aria-label="Sprites panel"] [aria-label="Options button"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Save to asset library"]').exists()).toBe(true))
    await wrapper.get('[aria-label="Save to asset library"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Asset save modal"]').exists()).toBe(true))
    const modal = wrapper.get('[aria-label="Asset save modal"]')
    expect(modal.get<HTMLInputElement>('input[type="checkbox"]').element.checked).toBe(false)
    await modal.get('form').trigger('submit')
    await vi.waitFor(() =>
      expect(assetApis.addAsset).toHaveBeenCalledWith(
        expect.objectContaining({
          displayName: 'Hero',
          type: AssetType.Sprite,
          visibility: Visibility.Private
        })
      )
    )
    expect(saveFiles).toHaveBeenCalledOnce()
    expect(wrapper.find('[aria-label="Asset share"]').exists()).toBe(false)
  })

  it('searches the asset library, imports a backdrop and manages it with undo and redo', async () => {
    await signIn()
    const config = { name: 'Grassland', path: 'grass.svg', x: 240, y: 180, imageWidth: 480, imageHeight: 360 }
    vi.mocked(assetApis.listAssets).mockResolvedValue({
      total: 1,
      data: [
        makeAsset('Grassland', AssetType.Backdrop, {
          'assets/__backdrop__.json': `data:application/json,${encodeURIComponent(JSON.stringify(config))}`,
          'assets/grass.svg': `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360"><rect width="480" height="360" fill="green"/></svg>')}`
        })
      ]
    })
    vi.mocked(assetApis.listSignedInUserAssets).mockResolvedValue({ total: 0, data: [] })
    const { wrapper } = await mountPages('/editor/alice/First%20flight')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Backdrops quick entry"]').exists()).toBe(true), {
      timeout: 4000
    })
    await wrapper.get('[aria-label="Backdrops quick entry"]').trigger('click')
    await wrapper.get('[aria-label="Add backdrop"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Add from asset library"]').exists()).toBe(true))
    await wrapper.get('[aria-label="Add from asset library"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Asset library modal"]').exists()).toBe(true))
    const modal = wrapper.get('[aria-label="Asset library modal"]')
    const grassland = '[aria-label="Asset list"] [title="Grassland"]'
    await vi.waitFor(() => expect(modal.find(grassland).exists()).toBe(true))
    await modal.get('input[placeholder="Search"]').setValue('grass')
    await vi.waitFor(() =>
      expect(assetApis.listAssets).toHaveBeenLastCalledWith(
        expect.objectContaining({ keyword: 'grass', type: AssetType.Backdrop, visibility: Visibility.Public })
      )
    )
    await modal
      .findAll('button')
      .find((button) => button.text() === 'My library')!
      .trigger('click')
    await vi.waitFor(() =>
      expect(assetApis.listSignedInUserAssets).toHaveBeenCalledWith(
        expect.objectContaining({ keyword: 'grass', type: AssetType.Backdrop })
      )
    )
    await vi.waitFor(() => expect(modal.text()).toContain('No matching assets'))
    await modal
      .findAll('button')
      .find((button) => button.text() === 'Public library')!
      .trigger('click')
    await vi.waitFor(() => expect(modal.find(grassland).exists()).toBe(true))
    await modal.get(grassland).trigger('click')
    await vi.waitFor(() => expect(modal.find('[aria-label="Asset preview"] img[alt="Grassland"]').exists()).toBe(true))
    expect(modal.get<HTMLButtonElement>('[aria-label="Add"]').element.disabled).toBe(false)
    await modal.get(grassland).trigger('click')
    expect(modal.find('[aria-label="Asset preview"]').exists()).toBe(false)
    expect(modal.get<HTMLInputElement>('input[placeholder="Search"]').element.value).toBe('grass')
    expect(modal.get<HTMLButtonElement>('[aria-label="Add"]').element.disabled).toBe(true)
    await modal.get(grassland).trigger('click')
    await modal.get('[aria-label="Add"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Asset library modal"]').exists()).toBe(false))
    const project = wrapper.getComponent(GameEditorStateProvider).props('state').project
    expect(project.stage.backdrops.map((backdrop) => backdrop.name)).toContain('Grassland')
    await wrapper.get('[aria-label="Backdrops management"] [aria-label="Options button"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Rename"]').exists()).toBe(true))
    await wrapper.get('[aria-label="Rename"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Rename modal"]').exists()).toBe(true))
    const rename = wrapper.get('[aria-label="Rename modal"]')
    await rename.get('[aria-label="Name input"] input').setValue('Landing')
    await rename.get('form').trigger('submit')
    await vi.waitFor(() => expect(project.stage.backdrops.map((backdrop) => backdrop.name)).toEqual(['Landing']))
    await wrapper.get('[aria-label="Undo button"]').trigger('click')
    await vi.waitFor(() => expect(project.stage.backdrops.map((backdrop) => backdrop.name)).toEqual(['Grassland']))
    await wrapper.get('[aria-label="Redo button"]').trigger('click')
    await vi.waitFor(() => expect(project.stage.backdrops.map((backdrop) => backdrop.name)).toEqual(['Landing']))
    await wrapper.get('[aria-label="Backdrop mode selector"] [aria-label="Scale"]').trigger('click')
    await vi.waitFor(() => expect(project.stage.mapMode).toBe('fillRatio'))
    await wrapper.get('[aria-label="Backdrops management"] [aria-label="Options button"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Duplicate"]').exists()).toBe(true))
    await wrapper.get('[aria-label="Duplicate"]').trigger('click')
    await vi.waitFor(() => expect(project.stage.backdrops).toHaveLength(2))
    await wrapper.get('[aria-label="Backdrops management"] [aria-label="Options button"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Remove"]').exists()).toBe(true))
    await wrapper.get('[aria-label="Remove"]').trigger('click')
    await vi.waitFor(() => expect(project.stage.backdrops.map((backdrop) => backdrop.name)).toEqual(['Landing']))
  })

  function makeShips() {
    const costumes = ['Idle', 'Flying'].map((name) => ({
      name,
      path: `${name}.svg`,
      x: 24,
      y: 18,
      imageWidth: 48,
      imageHeight: 36
    }))
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="36"><rect width="48" height="36" fill="blue"/></svg>'
    return Array.from({ length: 15 }, (_, index) => {
      const name = index === 0 ? 'Spaceship' : `Ship${index}`
      const dir = `assets/sprites/${name}`
      const config = { costumes: index === 0 ? costumes : costumes.slice(0, 1) }
      return makeAsset(name, AssetType.Sprite, {
        [`${dir}/index.json`]: `data:application/json,${encodeURIComponent(JSON.stringify(config))}`,
        [`${dir}/Idle.svg`]: `data:image/svg+xml,${encodeURIComponent(svg)}`,
        [`${dir}/Flying.svg`]: `data:image/svg+xml,${encodeURIComponent(svg)}`
      })
    })
  }

  it.each([false, true])(
    'limits sharing to owned assets and preserves admin actions (canManageAssets=%s)',
    async (canManageAssets) => {
      await signIn({ canManageAssets })
      const [own, other] = makeShips()
      vi.mocked(assetApis.listSignedInUserAssets).mockResolvedValue({
        total: 2,
        data: [own, { ...other, owner: 'bob' }]
      })
      const { wrapper } = await mountPages('/editor/alice/First%20flight')
      await vi.waitFor(() => expect(wrapper.find('[aria-label="Profile menu"]').exists()).toBe(true))
      await wrapper.get('[aria-label="Profile menu"]').trigger('click')
      const manage = () => wrapper.findAll('.ui-menu-item').find((item) => item.text() === 'Manage sprites')
      await vi.waitFor(() => expect(manage()).toBeDefined())
      await manage()!.trigger('click')
      await vi.waitFor(() => expect(wrapper.find('[aria-label="Select Spaceship"]').exists()).toBe(true))
      const dialog = wrapper.get('[aria-label="Asset library management modal"]')
      const share = dialog.get<HTMLButtonElement>('[aria-label="Share asset"]')
      expect(share.element.disabled).toBe(true)
      await dialog.get('[aria-label="Select Spaceship"]').trigger('click')
      expect(share.element.disabled).toBe(false)
      expect(dialog.find('[data-icon-type="more"]').exists()).toBe(canManageAssets)
      await dialog.get('[aria-label="Select Ship1"]').trigger('click')
      expect(share.element.disabled).toBe(true)
      expect(dialog.find('[data-icon-type="more"]').exists()).toBe(false)
    }
  )

  async function openSpriteLibrary() {
    const ships = makeShips()
    vi.mocked(assetApis.listAssets).mockResolvedValue({ total: ships.length, data: ships })
    const { wrapper } = await mountPages('/editor/alice/First%20flight')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Sprites panel"]').exists()).toBe(true), { timeout: 4000 })
    await wrapper.get('[aria-label="Sprites panel"]').get('[aria-label="Add"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Add from asset library"]').exists()).toBe(true))
    await wrapper.get('[aria-label="Add from asset library"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Asset library modal"]').exists()).toBe(true))
    const library = wrapper.get('[aria-label="Asset library modal"]')
    await vi.waitFor(() => expect(library.text()).toContain('Spaceship'))
    return { wrapper, library }
  }

  it('keeps sharing out of the personal library picker', async () => {
    await signIn()
    vi.mocked(assetApis.listSignedInUserAssets).mockResolvedValue({ total: 1, data: [makeShips()[0]] })
    const { library } = await openSpriteLibrary()
    await library
      .findAll('button')
      .find((button) => button.text() === 'My library')!
      .trigger('click')
    await vi.waitFor(() => expect(library.find('[aria-label="Select Ship1"]').exists()).toBe(false))
    await library.get('[aria-label="Select Spaceship"]').trigger('click')
    expect(library.get<HTMLButtonElement>('[aria-label="Add"]').element.disabled).toBe(false)
    expect(library.find('[data-icon-type="share"]').exists()).toBe(false)
  })

  it('keeps one preview while switching sprites and imports only the multi-selection', async () => {
    const { wrapper, library } = await openSpriteLibrary()
    const select = library.get('[aria-label="Select Spaceship"]')
    const last = library.get('[aria-label="Select Ship14"]')
    expect(library.get<HTMLButtonElement>('[aria-label="Add"]').element.disabled).toBe(true)
    await select.trigger('click')
    const preview = library.get('[aria-label="Asset preview"]')
    await vi.waitFor(() => expect(preview.text()).toContain('48 × 36 px'))
    await preview.get('[aria-label="Costume Flying"]').trigger('click')
    expect(select.attributes('aria-pressed')).toBe('true')
    expect(library.get<HTMLButtonElement>('[aria-label="Add"]').element.disabled).toBe(false)
    await last.trigger('click')
    expect(select.attributes('aria-pressed')).toBe('false')
    expect(last.attributes('aria-pressed')).toBe('true')
    expect(library.get('[aria-label="Asset preview"]').element).toBe(preview.element)
    await vi.waitFor(() => expect(preview.text()).toContain('Idle'))
    expect(preview.find('[aria-label="Costume Flying"]').exists()).toBe(false)
    expect(library.text().match(/Ship14/g)).toHaveLength(1)

    await library.get('[aria-label="Select multiple"]').trigger('click')
    await select.trigger('click')
    expect(last.attributes('aria-pressed')).toBe('true')
    expect(library.find('[aria-label="Add (2)"]').exists()).toBe(true)
    await library.get('[aria-label="View Ship14"]').trigger('click')
    await library.get('[aria-label="Deselect Ship14"]').trigger('click')
    expect(library.find('[aria-label="Add (1)"]').exists()).toBe(true)
    await last.trigger('click')
    await library.get('[aria-label="View Spaceship"]').trigger('click')
    await library.get('[aria-label="Add (2)"]').trigger('click')
    const project = wrapper.getComponent(GameEditorStateProvider).props('state').project
    await vi.waitFor(() => expect(project.sprites.map((sprite) => sprite.name)).toEqual(['Spaceship', 'Ship14']))
  })

  it('imports a sprite, selects its costume and groups costumes into an animation', async () => {
    const { wrapper, library } = await openSpriteLibrary()
    const select = library.get('[aria-label="Select Spaceship"]')
    const last = library.get('[aria-label="Select Ship14"]')
    await last.trigger('click')
    await library.get('[aria-label="Select multiple"]').trigger('click')
    await select.trigger('click')
    await library.get('[aria-label="Exit multi-select"]').trigger('click')
    expect(select.attributes('aria-pressed')).toBe('true')
    expect(last.attributes('aria-pressed')).toBe('false')
    const preview = library.get('[aria-label="Asset preview"]')
    await vi.waitFor(() => expect(preview.find('[aria-label="Costume Flying"]').exists()).toBe(true))
    await preview.get('[aria-label="Costume Flying"]').trigger('click')
    expect(preview.get('[aria-label="Costume Flying"]').attributes('aria-pressed')).toBe('true')
    await library.get('[aria-label="Add"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Costumes tab"]').exists()).toBe(true))
    const project = wrapper.getComponent(GameEditorStateProvider).props('state').project
    expect(project.sprites[0].name).toBe('Spaceship')
    expect(project.sprites[0].costumes.map((costume) => costume.name)).toEqual(['Idle', 'Flying'])
    expect(project.sprites[0].defaultCostume?.name).toBe('Idle')
    await wrapper.get('[aria-label="Costumes tab"]').trigger('click')
    await wrapper.get('[aria-label="Costumes management"]').get('[title="Flying"]').trigger('click')
    expect(project.sprites[0].defaultCostume?.name).toBe('Flying')
    await wrapper.get('[aria-label="Rename button"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Rename modal"]').exists()).toBe(true))
    const rename = wrapper.get('[aria-label="Rename modal"]')
    await rename.get('[aria-label="Name input"] input').setValue('Flight')
    await rename.get('form').trigger('submit')
    await vi.waitFor(() => expect(project.sprites[0].defaultCostume?.name).toBe('Flight'))
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Rename modal"]').exists()).toBe(false))

    await wrapper.get('[aria-label="Animations tab"]').trigger('click')
    await wrapper.get('[aria-label="Add animation"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Group costumes option"]').exists()).toBe(true))
    expect(wrapper.find('[aria-label="Generate animation"]').exists()).toBe(true)
    await wrapper.get('[aria-label="Group costumes option"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Group costumes modal"]').exists()).toBe(true))
    const grouping = wrapper.get('[aria-label="Group costumes modal"]')
    await grouping.get('[title="Idle"]').trigger('click')
    await grouping.get('[title="Flight"]').trigger('click')
    await grouping.get('[aria-label="Add animation button"]').trigger('click')
    await vi.waitFor(() => expect(project.sprites[0].animations).toHaveLength(1))
    expect(project.sprites[0].animations[0].costumes.map((costume) => costume.name)).toEqual(['Idle', 'Flight'])
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Edit duration"]').exists()).toBe(true))
    await wrapper.get('[aria-label="Edit duration"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Duration editor dropdown form"]').exists()).toBe(true))
    const duration = wrapper.get('[aria-label="Duration editor dropdown form"]')
    await duration.get('input').setValue('0.8')
    await duration.trigger('submit')
    await vi.waitFor(() => expect(project.sprites[0].animations[0].duration).toBe(0.8))
    await wrapper.get('[aria-label="Rename button"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Rename modal"]').exists()).toBe(true))
    const renameAnimation = wrapper.get('[aria-label="Rename modal"]')
    await renameAnimation.get('[aria-label="Name input"] input').setValue('Fly')
    await renameAnimation.get('form').trigger('submit')
    await vi.waitFor(() => expect(project.sprites[0].animations[0].name).toBe('Fly'))
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Rename modal"]').exists()).toBe(false))

    await wrapper.get('[aria-label="Edit bound state"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Bound state editor dropdown form"]').exists()).toBe(true))
    const binding = wrapper.get('[aria-label="Bound state editor dropdown form"]')
    await binding.get('[aria-label="State step"]').trigger('click')
    await binding.trigger('submit')
    await vi.waitFor(() =>
      expect(project.sprites[0].getAnimationBoundStates(project.sprites[0].animations[0].id)).toContain('step')
    )

    await wrapper.get('[aria-label="Map edit mode"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Map viewer"]').exists()).toBe(true))
    await wrapper.findAll('[title="Spaceship"]')[0].trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Sprite basic configuration"]').exists()).toBe(true))
    const settings = wrapper.get('[aria-label="Sprite basic configuration"]')
    await settings.get('[aria-label="X position input"] input').setValue('100')
    await vi.waitFor(() => expect(project.sprites[0].x).toBe(100))
    await settings.get('[aria-label="Y position input"] input').setValue('50')
    await vi.waitFor(() => expect(project.sprites[0].y).toBe(50))
    await settings.get('[aria-label="Size input"] input').setValue('75')
    await vi.waitFor(() => expect(project.sprites[0].size).toBe(0.75))
    await settings.get('[aria-label="Heading input"] input').setValue('45')
    await vi.waitFor(() => expect(project.sprites[0].heading).toBe(45))
    await settings.get('[aria-label="Visibility control"]').findAll('[role="button"]')[1].trigger('click')
    await vi.waitFor(() => expect(project.sprites[0].visible).toBe(false))
    await settings.get('[aria-label="Collapse button"]').trigger('click')
    await wrapper.get('[aria-label="Expand button"]').trigger('click')
    expect(wrapper.find('[aria-label="Sprite basic configuration"]').exists()).toBe(true)
    await wrapper.get('[aria-label="Default mode"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Sprites panel"]').exists()).toBe(true))
    await wrapper.get('[aria-label="Sprites panel"] [aria-label="Options button"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Duplicate"]').exists()).toBe(true))
    await wrapper.get('[aria-label="Duplicate"]').trigger('click')
    await vi.waitFor(() => expect(project.sprites).toHaveLength(2))
    expect(project.sprites[1].x).toBe(110)
    expect(project.sprites[1].y).toBe(40)
    expect(project.sprites[1].animations[0].name).toBe('Fly')
    await wrapper.get('[aria-label="Sprites panel"] [aria-label="Options button"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Rename"]').exists()).toBe(true))
    await wrapper.get('[aria-label="Rename"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Rename modal"]').exists()).toBe(true))
    const renameSprite = wrapper.get('[aria-label="Rename modal"]')
    await renameSprite.get('[aria-label="Name input"] input').setValue('Shuttle')
    await renameSprite.get('form').trigger('submit')
    await vi.waitFor(() => expect(project.sprites[1].name).toBe('Shuttle'))
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Rename modal"]').exists()).toBe(false))
    await wrapper.get('[aria-label="Sprites panel"] [aria-label="Options button"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Remove"]').exists()).toBe(true))
    await wrapper.get('[aria-label="Remove"]').trigger('click')
    await vi.waitFor(() => expect(project.sprites.map((sprite) => sprite.name)).toEqual(['Spaceship']))
  })

  it('configures map size and physics through map edit mode', async () => {
    const { wrapper } = await mountPages('/editor/alice/First%20flight')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Stage overview"]').exists()).toBe(true), { timeout: 4000 })
    await wrapper.get('[aria-label="Map edit mode"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Map viewer"]').exists()).toBe(true))
    const project = wrapper.getComponent(GameEditorStateProvider).props('state').project
    await wrapper.get('[aria-label="Width input"] input').setValue('960')
    await vi.waitFor(() => expect(project.stage.mapWidth).toBe(960))
    await wrapper.get('[aria-label="Height input"] input').setValue('720')
    await vi.waitFor(() => expect(project.stage.mapHeight).toBe(720))
    await wrapper.get('[aria-label="Physics input"]').trigger('click')
    await vi.waitFor(() => expect(project.stage.physics.enabled).toBe(true))
    const vertical = wrapper.findAll('label').find((item) => item.text() === 'Vertical')!
    await vertical.trigger('click')
    await vi.waitFor(() => expect(project.stage.layerSortMode).toBe('vertical'))
    await wrapper.get('[aria-label="Default mode"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Stage overview"]').exists()).toBe(true))
  })

  it('imports a sound, previews it and manages its copies', async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
    vi.spyOn(HTMLMediaElement.prototype, 'duration', 'get').mockReturnValue(1)
    class TestAudioContext {
      state = 'running'
      destination = {}
      createMediaElementSource() {
        return { connect() {} }
      }
      createGain() {
        return { gain: { value: 1 }, connect() {} }
      }
      async decodeAudioData() {
        return { getChannelData: () => new Float32Array(12800).fill(0.25) }
      }
    }
    vi.stubGlobal('AudioContext', TestAudioContext)
    vi.mocked(assetApis.listAssets).mockResolvedValue({
      total: 1,
      data: [
        makeAsset('Beep', AssetType.Sound, {
          'assets/sounds/Beep/index.json': `data:application/json,${encodeURIComponent(JSON.stringify({ path: 'beep.wav', rate: 12800, sampleCount: 12800 }))}`,
          'assets/sounds/Beep/beep.wav': `data:audio/wav;base64,${readFileSync('src/components/project/game/default-project/assets/sounds/grass footsteps/sound.wav').toString('base64')}`
        })
      ]
    })
    const { wrapper } = await mountPages('/editor/alice/First%20flight')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Sounds quick entry"]').exists()).toBe(true), {
      timeout: 4000
    })
    await wrapper.get('[aria-label="Sounds quick entry"]').trigger('click')
    await wrapper.get('[aria-label="Add sound button"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Add from asset library"]').exists()).toBe(true))
    await wrapper.get('[aria-label="Add from asset library"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Asset library modal"]').exists()).toBe(true))
    const library = wrapper.get('[aria-label="Asset library modal"]')
    await vi.waitFor(() => expect(library.text()).toContain('Beep'))
    await library.get('[title="Beep"]').trigger('click')
    await library.get('[aria-label="Add"]').trigger('click')
    const project = wrapper.getComponent(GameEditorStateProvider).props('state').project
    await vi.waitFor(() => expect(project.sounds.map((sound) => sound.name)).toEqual(['Beep']))
    await vi.waitFor(() => expect(wrapper.find('.volume-slider').exists()).toBe(true))
    await wrapper.get('.volume-slider input').setValue('0.5')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Save button"]').exists()).toBe(true))
    await wrapper.get('[aria-label="Cancel button"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Save button"]').exists()).toBe(false))
    await wrapper.get('.play-control-play').trigger('click')
    await vi.waitFor(() => expect(play).toHaveBeenCalled())
    await wrapper.get('.play-control-stop').trigger('click')
    await wrapper.get('[aria-label="Sounds management"] [aria-label="Options button"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Duplicate"]').exists()).toBe(true))
    await wrapper.get('[aria-label="Duplicate"]').trigger('click')
    await vi.waitFor(() => expect(project.sounds).toHaveLength(2))
    await wrapper.get('[aria-label="Sounds management"] [aria-label="Options button"]').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[aria-label="Remove"]').exists()).toBe(true))
    await wrapper.get('[aria-label="Remove"]').trigger('click')
    await vi.waitFor(() => expect(project.sounds.map((sound) => sound.name)).toEqual(['Beep']))
  })

  it('respects simple mode and read-only debugging in a Playground lesson’s embedded SPX editor', async () => {
    await signIn()
    const config = { project: { type: 'spx', root: 'practice' }, inEditorPath: '', copilotContext: '' }
    vi.mocked(getProject).mockResolvedValue({
      ...makeProject('lesson'),
      type: ProjectType.PlaygroundLesson,
      files: {
        'index.json': 'data:application/json,' + encodeURIComponent(JSON.stringify(config)),
        'main_lesson.gox': 'data:text/plain,onStart%20%3D%3E%20%7B%7D',
        'practice/assets/index.json': 'data:application/json,%7B%7D'
      }
    })
    const { router, wrapper } = await mountPages('/editor/alice/lesson/project/simple/sprites')
    const undo = () => wrapper.find('[aria-label="Undo button"]').exists()
    const modes = () => wrapper.find('[aria-label="Editor mode menu"]').exists()
    await vi.waitFor(
      () => expect(wrapper.getComponent(GameEditorStateProvider).props('state').selectedEditMode).toBe('simple'),
      { timeout: 4000 }
    )
    const state = wrapper.getComponent(GameEditorStateProvider).props('state')
    expect(modes()).toBe(false)
    expect(undo()).toBe(true)
    state.runtime.setRunning({ mode: 'debug', initializing: true })
    await vi.waitFor(() => expect(undo()).toBe(false))
    state.runtime.setRunning({ mode: 'none' })
    await vi.waitFor(() => expect(undo()).toBe(true))
    await router.push('/editor/alice/lesson/project/stage/code')
    await vi.waitFor(() => expect(modes()).toBe(true))
  })
})
