import { computed, defineComponent, nextTick, ref, watch, type PropType, type WatchSource } from 'vue'
import { afterEach, beforeEach, describe, expect, vi, it } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import type { IScopedRouter } from '@/utils/route'
import { ProgressReporter } from '@/utils/progress'
import { QueryMode, useQuery, type QueryRet } from '@/utils/query'
import { FS } from '@/models/common/fs'
import { setupAigcMock } from '@/models/game/gen/aigc-mock' // Put me before importing `@/apis/aigc`
import { TaskType } from '@/apis/aigc'
import type { CloudRecordWithLocalBackup } from '@/models/common/cloud/storage'
import { mockCloudRecord } from '@/models/common/cloud/test'
import { GameProject } from '@/models/game/project'
import { Sprite } from '@/models/game/sprite'
import { Sound } from '@/models/game/sound'
import { Backdrop } from '@/models/game/backdrop'
import { Monitor } from '@/models/game/widget/monitor'
import { Costume } from '@/models/game/costume'
import { Animation } from '@/models/game/animation'
import { AnimationGen } from '@/models/game/gen/animation-gen'
import { CostumeGen } from '@/models/game/gen/costume-gen'
import { blockFirstTask, injectTaskNotFound, mockSaveFile } from '@/models/game/gen/test-helpers'
import { mockFile } from '@/models/common/test'
import { makeSignedInMock, makeSignedInUser, makeSignedInUserQuery } from '@/stores/user/test'
import * as editing from '../../common/editing'
import { EditMode, GameEditorState, type Selected } from './index'

function makeEmptyProject(): GameProject {
  const project = new GameProject(new FS())
  return project
}

function makeProjectWithResources(): GameProject {
  const project = new GameProject(new FS())

  // Add sounds
  const sound1 = new Sound(new FS(), 'sound1', mockFile())
  const sound2 = new Sound(new FS(), 'sound2', mockFile())
  project.addSound(sound1)
  project.addSound(sound2)

  // Add backdrop
  project.stage.addBackdrop(new Backdrop(new FS(), 'backdrop1', mockFile()))
  project.stage.addBackdrop(new Backdrop(new FS(), 'backdrop2', mockFile()))

  // Add widget
  project.stage.addWidget(
    new Monitor('monitor1', {
      x: 10,
      y: 20,
      label: 'Score',
      variableName: 'score'
    })
  )
  project.stage.addWidget(
    new Monitor('monitor2', {
      x: 30,
      y: 40,
      label: 'Health',
      variableName: 'health'
    })
  )

  // Add sprites with costumes and animations
  const sprite1 = new Sprite(new FS(), 'sprite1')
  sprite1.addCostume(new Costume(new FS(), 'costume1', mockFile()))
  sprite1.addCostume(new Costume(new FS(), 'costume2', mockFile()))

  const animation1 = Animation.create('animation1', [
    new Costume(new FS(), 'anim1', mockFile()),
    new Costume(new FS(), 'anim2', mockFile())
  ])
  const animation2 = Animation.create('animation2', [
    new Costume(new FS(), 'anim3', mockFile()),
    new Costume(new FS(), 'anim4', mockFile())
  ])
  sprite1.addAnimation(animation1)
  sprite1.addAnimation(animation2)
  project.addSprite(sprite1)

  const sprite2 = new Sprite(new FS(), 'sprite2')
  sprite2.addCostume(new Costume(new FS(), 'costume3', mockFile()))
  sprite2.addCostume(new Costume(new FS(), 'costume4', mockFile()))
  project.addSprite(sprite2)

  return project
}

function makeRouter() {
  const currentPath = ref<string[]>([])
  return {
    currentPath,
    push: vi.fn().mockResolvedValue(undefined)
  } satisfies IScopedRouter
}

function makeEditorState(
  project: GameProject = makeEmptyProject(),
  isOnline: WatchSource<boolean> = ref(true),
  userQuery: ReturnType<typeof makeSignedInUserQuery> = makeSignedInUserQuery(makeSignedInUser('user')),
  cloudRecord?: CloudRecordWithLocalBackup
): GameEditorState<editing.CloudEditing> {
  const signedIn = makeSignedInMock(userQuery)
  const projectEditing = new editing.CloudEditing(
    project,
    isOnline,
    {
      confirmDiscardOtherBackup: vi.fn(),
      confirmDiscardStaleBackup: vi.fn(),
      openProject: vi.fn()
    },
    cloudRecord
  )
  const state = new GameEditorState(project, projectEditing, cloudRecord ?? null, signedIn, () => true)
  state.addDisposable(projectEditing)
  return state
}

describe('GameEditorState', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('keeps undo history separate for independent effect-free game sessions', async () => {
    const first = makeEditorState()
    const second = makeEditorState()
    try {
      expect(first.cloudRecord).toBeNull()
      expect(first.history).toBe(first.editing.history)
      expect(second.history).toBe(second.editing.history)
      expect(first.history).not.toBe(second.history)
      await first.history.doAction({ name: { en: 'Rename', zh: '改名' } }, () => first.project.setDisplayName('Draft'))
      expect(first.history.getUndoAction()).not.toBeNull()
      expect(second.history.getUndoAction()).toBeNull()
    } finally {
      first.dispose()
      second.dispose()
    }
  })

  it('exposes codeReadOnly for Simple Mode throughout the runtime preview', async () => {
    const state = makeEditorState()
    try {
      await flushPromises()
      expect(state.codeReadOnly).toBe(false)
      state.runtime.setRunning({ mode: 'debug', initializing: true })
      expect(state.codeReadOnly).toBe(false)
      state.selectEditMode(EditMode.Simple)
      expect(state.codeReadOnly).toBe(true)
      expect(state.codeReadOnlyReason).toEqual({
        en: 'Stop the run before editing code',
        zh: '请先停止运行，再修改代码'
      })
      state.runtime.setRunning({ mode: 'debug', initializing: false }, 'files-hash')
      state.runtime.emit('didExit', 0)
      expect(state.codeReadOnly).toBe(true)
      state.runtime.setRunning({ mode: 'debug', initializing: false, initializingError: new Error('failed') })
      expect(state.codeReadOnly).toBe(true)
      state.selectEditMode(EditMode.Default)
      expect(state.codeReadOnly).toBe(false)
      state.selectEditMode(EditMode.Simple)
      state.runtime.setRunning({ mode: 'none' })
      expect(state.codeReadOnly).toBe(false)
    } finally {
      state.dispose()
    }
  })

  it('defaults to an unrestricted API list and a hidden ruler and reacts to updates', () => {
    const state = makeEditorState()
    const changes: [string[] | null, boolean][] = []
    const stop = watch([() => state.apiWhitelist, () => state.rulerEnabled], (value) => changes.push(value), {
      flush: 'sync'
    })
    try {
      expect(state.apiWhitelist).toBeNull()
      expect(state.rulerEnabled).toBe(false)

      state.setAPIWhitelist([])
      state.setRulerEnabled(true)
      state.setAPIWhitelist(null)
      state.setRulerEnabled(false)

      expect(changes).toEqual([
        [[], false],
        [[], true],
        [null, true],
        [null, false]
      ])
    } finally {
      stop()
      state.dispose()
    }
  })

  describe('initialization', () => {
    it('should initialize with empty project and default to sprite selection', async () => {
      const project = makeEmptyProject()
      const editorState = makeEditorState(project)

      await flushPromises()

      expect(editorState.selected.type).toBe('sprite')
      if (editorState.selected.type === 'sprite') {
        expect(editorState.selected.sprite).toBeNull()
      }
      expect(editorState.selectedSprite).toBeNull()

      editorState.dispose()
    })

    it('should initialize with normal project and auto-select first sprite', async () => {
      const project = makeProjectWithResources()
      const editorState = makeEditorState(project)

      await flushPromises()

      expect(editorState.selected.type).toBe('sprite')
      if (editorState.selected.type === 'sprite') {
        expect(editorState.selected.sprite).toBe(project.sprites[0])
      }
      expect(editorState.selectedSprite).toBe(project.sprites[0])
      expect(editorState.spriteState).not.toBeNull()

      editorState.dispose()
    })
  })

  describe('selection methods', () => {
    it('should select stage correctly', async () => {
      const project = makeProjectWithResources()
      const editorState = makeEditorState(project)

      editorState.select({ type: 'stage' })
      await flushPromises()

      expect(editorState.selected).toEqual({
        type: 'stage',
        stageSelected: {
          type: 'code'
        }
      } satisfies Selected)
      expect(editorState.selectedSprite).toBeNull()

      editorState.dispose()
    })

    it('should select sprite by id correctly', async () => {
      const project = makeProjectWithResources()
      const editorState = makeEditorState(project)
      const sprite = project.sprites[1] // sprite2

      editorState.select({ type: 'sprite', id: sprite.id })
      await flushPromises()

      expect(editorState.selected).toEqual({
        type: 'sprite',
        sprite,
        spriteSelected: {
          type: 'code'
        }
      } satisfies Selected)
      expect(editorState.selectedSprite).toBe(sprite)
      expect(editorState.spriteState).not.toBeNull()

      editorState.dispose()
    })

    it('should handle non-existent sprite id gracefully', async () => {
      const project = makeProjectWithResources()
      const editorState = makeEditorState(project)

      editorState.select({ type: 'sprite', id: 'non-existent-id' })
      await flushPromises()

      expect(editorState.selected).toEqual({
        type: 'sprite',
        sprite: project.sprites[0],
        spriteSelected: {
          type: 'code'
        }
      } satisfies Selected)
      // When selecting a non-existent sprite ID, the selectedSpriteIdRef is set but no sprite is found
      // The auto-selection logic will kick in and select the first sprite
      expect(editorState.selectedSprite).toBe(project.sprites[0])

      editorState.dispose()
    })

    it('should select correctly with undo/redo', async () => {
      const project = makeProjectWithResources()
      const editorState = makeEditorState(project)
      expect(editorState.history).toBe(editorState.editing.history)

      editorState.selectCostume(project.sprites[0].id, project.sprites[0].costumes[0].id)
      await flushPromises()

      await editorState.history.doAction({ name: { en: 'test', zh: '测试' } }, () =>
        editorState.selectCostume(project.sprites[0].id, project.sprites[0].costumes[1].id)
      )
      await flushPromises()

      expect(editorState.selectedCostume?.name).toBe(project.sprites[0].costumes[1].name)

      await editorState.history.undo()
      await flushPromises()

      expect(editorState.selectedCostume?.name).toBe(project.sprites[0].costumes[0].name)

      await editorState.history.doAction({ name: { en: 'test', zh: '测试' } }, () =>
        editorState.selectCostume(project.sprites[0].id, project.sprites[0].costumes[1].id)
      )
      await flushPromises()

      expect(editorState.selectedCostume?.name).toBe(project.sprites[0].costumes[1].name)
    })
  })

  describe('selectByName methods', () => {
    it('should select sprite by name correctly', async () => {
      const project = makeProjectWithResources()
      const editorState = makeEditorState(project)

      editorState.selectByName({ type: 'sprite', name: 'sprite2' })
      await flushPromises()

      expect(editorState.selected).toEqual({
        type: 'sprite',
        sprite: project.sprites[1],
        spriteSelected: {
          type: 'code'
        }
      } satisfies Selected)
      expect(editorState.selectedSprite?.name).toBe('sprite2')

      editorState.dispose()
    })

    it('should handle non-existent names gracefully', async () => {
      const project = makeProjectWithResources()
      const editorState = makeEditorState(project)

      editorState.selectByName({ type: 'sprite', name: 'non-existent' })
      await flushPromises()

      expect(editorState.selected).toEqual({
        type: 'sprite',
        sprite: project.sprites[0],
        spriteSelected: {
          type: 'code'
        }
      } satisfies Selected)
      // When selecting by a non-existent name, the select method is called with null ID
      // The auto-selection logic will kick in and select the first sprite
      expect(editorState.selectedSprite).toBe(project.sprites[0])

      editorState.dispose()
    })
  })

  describe('convenience selection methods', () => {
    it('should select sprite by id using selectSprite', async () => {
      const project = makeProjectWithResources()
      const editorState = makeEditorState(project)
      const sprite = project.sprites[0]

      editorState.selectSprite(sprite.id)
      await flushPromises()

      expect(editorState.selectedSprite).toBe(sprite)

      editorState.dispose()
    })

    it('should select sound by id using selectSound', async () => {
      const project = makeProjectWithResources()
      const editorState = makeEditorState(project)
      const sound = project.sounds[0]

      editorState.selectSound(sound.id)
      await flushPromises()

      expect(editorState.selected).toEqual({
        type: 'stage',
        stageSelected: {
          type: 'sounds',
          sound
        }
      } satisfies Selected)

      editorState.dispose()
    })

    it('should select widget correctly', async () => {
      const project = makeProjectWithResources()
      const editorState = makeEditorState(project)
      const widget = project.stage.widgets[0]

      editorState.selectWidget(widget.id)
      await flushPromises()

      expect(editorState.selected).toEqual({
        type: 'stage',
        stageSelected: {
          type: 'widgets',
          widget
        }
      } satisfies Selected)

      editorState.dispose()
    })

    it('should select backdrop correctly', async () => {
      const project = makeProjectWithResources()
      const editorState = makeEditorState(project)
      const backdrop = project.stage.backdrops[0]

      editorState.selectBackdrop(backdrop.id)
      await flushPromises()

      expect(editorState.selected).toEqual({
        type: 'stage',
        stageSelected: {
          type: 'backdrops',
          backdrop
        }
      } satisfies Selected)

      editorState.dispose()
    })

    it('should select costume correctly', async () => {
      const project = makeProjectWithResources()
      const editorState = makeEditorState(project)
      const sprite = project.sprites[0]
      const costume = sprite.costumes[1] // costume2

      editorState.selectCostume(sprite.id, costume.id)
      await flushPromises()

      expect(editorState.selected).toEqual({
        type: 'sprite',
        sprite,
        spriteSelected: {
          type: 'costumes',
          costume
        }
      } satisfies Selected)
      expect(editorState.selectedSprite).toBe(sprite)
      expect(editorState.spriteState).not.toBeNull()

      editorState.dispose()
    })

    it('should select animation correctly', async () => {
      const project = makeProjectWithResources()
      const editorState = makeEditorState(project)
      const sprite = project.sprites[0]
      const animation = sprite.animations[1]

      editorState.selectAnimation(sprite.id, animation.id)
      await flushPromises()

      expect(editorState.selected).toEqual({
        type: 'sprite',
        sprite,
        spriteSelected: {
          type: 'animations',
          animation
        }
      } satisfies Selected)
      expect(editorState.selectedSprite).toBe(sprite)
      expect(editorState.spriteState).not.toBeNull()

      editorState.dispose()
    })
  })

  describe('selectResource method', () => {
    it('should select different resource types correctly', async () => {
      const project = makeProjectWithResources()
      const editorState = makeEditorState(project)

      // Test sprite selection
      editorState.selectResource(project.sprites[1])
      expect(editorState.selectedSprite).toBe(project.sprites[1])

      // Test sound selection
      editorState.selectResource(project.sounds[1])
      expect(editorState.selected).toEqual({
        type: 'stage',
        stageSelected: {
          type: 'sounds',
          sound: project.sounds[1]
        }
      } satisfies Selected)

      // Test stage selection
      editorState.selectResource(project.stage)
      expect(editorState.selected.type).toBe('stage')

      // Test backdrop selection (check that method was called)
      const selectBackdropSpy = vi.spyOn(editorState.stageState, 'selectBackdrop')
      editorState.selectResource(project.stage.backdrops[1])
      expect(selectBackdropSpy).toHaveBeenCalledWith(project.stage.backdrops[1].id)

      // Test widget selection (check that method was called)
      const selectWidgetSpy = vi.spyOn(editorState.stageState, 'selectWidget')
      editorState.selectResource(project.stage.widgets[1])
      expect(selectWidgetSpy).toHaveBeenCalledWith(project.stage.widgets[1].id)

      // Test costume selection
      const costume = project.sprites[1].costumes[1]
      editorState.selectResource(costume)
      expect(editorState.selected).toEqual({
        type: 'sprite',
        sprite: project.sprites[1],
        spriteSelected: {
          type: 'costumes',
          costume
        }
      } satisfies Selected)

      // Test animation selection
      const animation = project.sprites[0].animations[1]
      editorState.selectResource(animation)
      expect(editorState.selected).toEqual({
        type: 'sprite',
        sprite: project.sprites[0],
        spriteSelected: {
          type: 'animations',
          animation
        }
      } satisfies Selected)

      editorState.dispose()
    })
  })

  describe('router integration', () => {
    it('disposes the old editor before selecting a new path when identity and path props change', async () => {
      const projects = {
        first: makeProjectWithResources(),
        second: makeProjectWithResources()
      }
      const pushes: Array<{ id: string; path: string[] }> = []
      let queryRet!: QueryRet<GameEditorState>

      const wrapper = mount(
        defineComponent({
          props: {
            id: { type: String as PropType<'first' | 'second'>, required: true },
            path: { type: Array as PropType<string[]>, required: true }
          },
          setup(props) {
            const inEditorRouter: IScopedRouter = {
              currentPath: computed(() => props.path),
              push: async (path) => {
                pushes.push({ id: props.id, path })
              }
            }
            queryRet = useQuery({
              queryFn: async (ctx) => {
                const id = props.id
                // Yield one Vue tick so prop updates can overlap with the previous query.
                await nextTick()
                const editorState = makeEditorState(projects[id])
                editorState.disposeOnSignal(ctx.signal)
                editorState.syncWithRouter(inEditorRouter)
                return editorState
              },
              failureSummaryMessage: { en: 'Failed to load editor', zh: '加载编辑器失败' },
              mode: QueryMode.BlockingRefresh
            })
            return () => null
          }
        }),
        { props: { id: 'first', path: ['sprites', 'sprite1', 'code'] } }
      )

      try {
        await flushPromises()
        const oldState = queryRet.data.value!
        const oldSelection = oldState.selected
        pushes.length = 0

        await wrapper.setProps({ id: 'second', path: ['sounds', 'sound2'] })
        await flushPromises()

        expect(oldState.isDisposed).toBe(true)
        expect(oldState.selected).toEqual(oldSelection)
        expect(queryRet.data.value?.selected).toEqual({
          type: 'stage',
          stageSelected: { type: 'sounds', sound: projects.second.sounds[1] }
        } satisfies Selected)
        expect(pushes.length).toBeGreaterThan(0)
        expect(pushes.every(({ id }) => id === 'second')).toBe(true)
      } finally {
        wrapper.unmount()
      }
    })

    it('should sync selection to router correctly', async () => {
      const project = makeProjectWithResources()
      const editorState = makeEditorState(project)
      const router = makeRouter()

      editorState.syncWithRouter(router)
      await flushPromises()

      // Select sprite and check router push
      editorState.selectSprite(project.sprites[1].id)
      await flushPromises()

      expect(router.push).toHaveBeenCalledWith(['sprites', 'sprite2', 'code'])

      editorState.dispose()
    })

    it('should sync from router to selection correctly', async () => {
      const project = makeProjectWithResources()
      const editorState = makeEditorState(project)
      const router = makeRouter()

      editorState.syncWithRouter(router)
      await flushPromises()

      // Simulate router change
      router.currentPath.value = ['sounds', 'sound2']
      await flushPromises()

      expect(editorState.selected).toEqual({
        type: 'stage',
        stageSelected: {
          type: 'sounds',
          sound: project.sounds[1]
        }
      } satisfies Selected)

      editorState.dispose()
    })

    it('should handle legacy bare sounds route correctly', async () => {
      const project = makeProjectWithResources()
      const editorState = makeEditorState(project)
      const router = makeRouter()

      editorState.syncWithRouter(router)
      await flushPromises()

      // Simulate old top-level sounds route without sound name
      router.currentPath.value = ['sounds']
      await flushPromises()

      expect(editorState.selected).toEqual({
        type: 'stage',
        stageSelected: {
          type: 'sounds',
          sound: project.sounds[0]
        }
      } satisfies Selected)

      editorState.dispose()
    })

    it('should handle stage routes correctly', async () => {
      const project = makeProjectWithResources()
      const editorState = makeEditorState(project)
      const router = makeRouter()

      editorState.syncWithRouter(router)
      await flushPromises()

      // Navigate to stage
      router.currentPath.value = ['stage']
      await flushPromises()

      expect(editorState.selected.type).toBe('stage')

      editorState.dispose()
    })

    it('should handle sprite sub-routes correctly', async () => {
      const project = makeProjectWithResources()
      const editorState = makeEditorState(project)
      const router = makeRouter()

      editorState.syncWithRouter(router)
      await flushPromises()

      // Navigate to sprite with costume selection
      router.currentPath.value = ['sprites', 'sprite1', 'costumes', 'costume2']
      await flushPromises()

      expect(editorState.selected).toEqual({
        type: 'sprite',
        sprite: project.sprites[0],
        spriteSelected: {
          type: 'costumes',
          costume: project.sprites[0].costumes[1]
        }
      } satisfies Selected)

      editorState.dispose()
    })

    it.each(['costumes', 'animations'] as const)('resolves %s gens and finished resources by name', (type) => {
      const project = makeProjectWithResources()
      const editor = makeEditorState(project)
      try {
        const sprite = project.sprites[0]
        const gen =
          type === 'costumes'
            ? new CostumeGen({ settings: { name: 'gen1' } })
            : new AnimationGen({ settings: { name: 'gen1' } })
        if (gen instanceof CostumeGen) sprite.addCostumeGen(gen)
        else sprite.addAnimationGen(gen)

        const route = ['sprites', sprite.name, type]
        editor.selectByRoute([...route, gen.name])
        expect(editor.spriteState?.getRoute()).toEqual([type, gen.name])
        editor.selectByRoute([...route, 'missing'])
        expect(editor.spriteState?.getRoute()).toEqual([type, gen.name])

        const resource = type === 'costumes' ? sprite.costumes[0] : sprite.animations[0]
        editor.selectByRoute([...route, resource.name])
        expect(editor.spriteState?.getRoute()).toEqual([type, resource.name])
      } finally {
        editor.dispose()
      }
    })

    it('preserves costume generation selection through router-synced finish, undo and redo', async () => {
      const project = makeProjectWithResources()
      const editor = makeEditorState(project)
      const router = {
        currentPath: ref<string[]>([]),
        push: vi.fn(async (path: string[]) => {
          router.currentPath.value = [...path]
        })
      } satisfies IScopedRouter
      try {
        editor.syncWithRouter(router)
        await flushPromises()
        const sprite = project.sprites[0]
        const gen = new CostumeGen({ settings: { name: 'cape' } })
        sprite.addCostumeGen(gen)
        editor.selectCostume(sprite.id, gen.id)
        await flushPromises()
        expect(editor.spriteState?.costumesState.selectedGen?.id).toBe(gen.id)

        const finished = new Costume(new FS(), gen.name, mockFile('cape.png'), { id: gen.id })
        await editor.history.doAction({ name: { en: 'Add costume', zh: '添加造型' } }, () => {
          sprite.removeCostumeGen(gen.id)
          sprite.addCostume(finished)
          sprite.setDefaultCostume(finished.id)
        })
        await flushPromises()
        expect(editor.spriteState?.costumesState.selected?.id).toBe(gen.id)
        expect(router.currentPath.value).toEqual(['sprites', sprite.name, 'costumes', finished.name])

        await editor.history.undo()
        await flushPromises()
        expect(editor.spriteState?.costumesState.selectedGen?.id).toBe(gen.id)
        expect(router.currentPath.value).toEqual(['sprites', sprite.name, 'costumes', gen.name])

        await editor.history.redo()
        await flushPromises()
        expect(editor.spriteState?.costumesState.selected?.id).toBe(gen.id)
        expect(editor.spriteState?.costumesState.selectedGen).toBeNull()
      } finally {
        editor.dispose()
      }
    })

    it.each([makeSignedInUser('other-user'), null])(
      'loads persisted sprite content generations for non-owners without marking dirty and retries with a new task',
      async (viewer) => {
        vi.useRealTimers()
        const aigcMock = setupAigcMock()
        aigcMock.reset()
        mockSaveFile()
        const source = makeProjectWithResources()
        const sourceEditor = makeEditorState(source, ref(true), makeSignedInUserQuery(makeSignedInUser('test-owner')))
        const gen = new CostumeGen({ settings: { name: 'cape' } })
        source.sprites[0].addCostumeGen(gen)
        const release = blockFirstTask(aigcMock, TaskType.GenerateCostume)
        const pending = sourceEditor.genState.generate(gen).catch(() => {})
        const loaded = new GameProject(new FS())
        let editor: GameEditorState | null = null
        try {
          await aigcMock.waitForTaskCount(1)
          await flushPromises()
          const [firstTaskId] = [...aigcMock.tasks.keys()]
          const persistedFiles = source.export().files
          sourceEditor.dispose()
          source.dispose()

          injectTaskNotFound(aigcMock)
          const cloudRecord = mockCloudRecord(
            { owner: 'test-owner', name: 'test-project' },
            makeSignedInMock(makeSignedInUserQuery(viewer))
          )
          vi.spyOn(cloudRecord, 'read').mockResolvedValue({
            metadata: source.export().metadata,
            files: persistedFiles
          })
          editor = makeEditorState(loaded, ref(true), makeSignedInUserQuery(viewer), cloudRecord)
          expect(editor.cloudRecord).toBe(cloudRecord)
          expect(editor.cloudRecord?.isOwnedByCurrentUser).toBe(false)
          await editor.editing.loadProject({
            reporter: new ProgressReporter(() => {}),
            signal: new AbortController().signal
          })
          editor.editing.init()
          expect(loaded.sprites[0].costumeGens.map((g) => g.id)).toEqual([gen.id])
          const [restored] = loaded.sprites[0].costumeGens
          await vi.waitFor(() => expect(editor!.genState.getGenerateState(restored).status).toBe('failed'))
          expect(editor.editing.dirty).toBe(false)

          await editor.genState.generate(restored)
          expect([...aigcMock.tasks.keys()]).toEqual([firstTaskId, expect.not.stringMatching(`^${firstTaskId}$`)])
        } finally {
          release()
          sourceEditor.dispose()
          editor?.dispose()
          loaded.dispose()
          source.dispose()
          await pending
        }
      }
    )

    it('isolates generation runtime state per GameEditorState and keeps backend tasks alive on dispose', async () => {
      vi.useRealTimers()
      const aigcMock = setupAigcMock()
      aigcMock.reset()
      mockSaveFile()
      const projectA = makeProjectWithResources()
      const projectB = makeProjectWithResources()
      const editorA = makeEditorState(projectA)
      const editorB = makeEditorState(projectB)
      const genA = new CostumeGen({ settings: { name: 'cape' } })
      projectA.sprites[0].addCostumeGen(genA)
      const release = blockFirstTask(aigcMock, TaskType.GenerateCostume)
      const pending = editorA.genState.generate(genA).catch(() => {})
      try {
        await aigcMock.waitForTaskCount(1)
        await flushPromises()
        expect(editorA.genState.getGenerateState(genA).status).toBe('running')
        expect(editorB.genState.getGenerateState(genA).status).toBe('initial')

        editorA.dispose()
        expect(aigcMock.cancelTask).not.toHaveBeenCalled()
        expect(editorA.genState.getGenerateState(genA).status).toBe('initial')
      } finally {
        release()
        editorA.dispose()
        editorB.dispose()
        projectA.dispose()
        projectB.dispose()
        await pending
      }
    })

    it('resets generation runtime state and re-probes active tasks when the signed-in account changes', async () => {
      vi.useRealTimers()
      const aigcMock = setupAigcMock()
      aigcMock.reset()
      mockSaveFile()
      const project = makeProjectWithResources()
      const userQuery = makeSignedInUserQuery(makeSignedInUser('owner-a'))
      const editor = makeEditorState(project, ref(true), userQuery)
      const gen = new CostumeGen({ settings: { name: 'cape' } })
      project.sprites[0].addCostumeGen(gen)
      try {
        await editor.genState.generate(gen)
        expect(editor.genState.getGenerateState(gen).status).toBe('finished')

        injectTaskNotFound(aigcMock)
        userQuery.data.value = makeSignedInUser('owner-b')
        await vi.waitFor(() => expect(editor.genState.getGenerateState(gen).status).toBe('failed'))
      } finally {
        editor.dispose()
        project.dispose()
      }
    })

    it('should select the focused sprite for a Simple Mode route', async () => {
      const project = makeProjectWithResources()
      const editorState = makeEditorState(project)
      const router = makeRouter()

      editorState.syncWithRouter(router)
      router.currentPath.value = ['simple', 'sprites', 'sprite2']
      await flushPromises()

      expect(editorState.selectedEditMode).toBe(EditMode.Simple)
      expect(editorState.selected).toEqual({
        type: 'sprite',
        sprite: project.sprites[1],
        spriteSelected: { type: 'code' }
      } satisfies Selected)
      expect(router.push).toHaveBeenCalledWith(['simple', 'sprites', 'sprite2', 'code'])

      editorState.dispose()
    })

    it('should default to sprites route when no specific route provided', async () => {
      const project = makeProjectWithResources()
      const editorState = makeEditorState(project)
      const router = makeRouter()

      editorState.syncWithRouter(router)
      await flushPromises()

      // Navigate with empty path (should default to sprites)
      router.currentPath.value = []
      await flushPromises()

      expect(editorState.selected).toEqual({
        type: 'sprite',
        sprite: project.sprites[0],
        spriteSelected: {
          type: 'code'
        }
      } satisfies Selected)

      editorState.dispose()
    })

    it('should do replace instead of push when selected resource renamed', async () => {
      const project = makeProjectWithResources()
      const editorState = makeEditorState(project)
      const router = makeRouter()

      editorState.syncWithRouter(router)
      await flushPromises()

      router.push.mockClear()
      // Simulate resource rename
      project.sprites[0].setName('newSpriteName')
      await flushPromises()

      expect(router.push).toHaveBeenCalledOnce()
      expect(router.push).toHaveBeenCalledWith(['sprites', 'newSpriteName', 'code'], { replace: true })

      editorState.selectCostume(project.sprites[0].id, project.sprites[0].costumes[0].id)
      await flushPromises()

      router.push.mockClear()
      project.sprites[0].costumes[0].setName('newCostumeName')
      await flushPromises()

      expect(router.push).toHaveBeenCalledOnce()
      expect(router.push).toHaveBeenCalledWith(['sprites', 'newSpriteName', 'costumes', 'newCostumeName'], {
        replace: true
      })

      editorState.dispose()
    })
  })

  describe('resource management', () => {
    it('should auto-select first sprite when current selection becomes invalid', async () => {
      const project = makeProjectWithResources()
      const editorState = makeEditorState(project)

      // Select second sprite
      editorState.selectSprite(project.sprites[1].id)
      await flushPromises()
      expect(editorState.selectedSprite).toBe(project.sprites[1])

      // Remove the selected sprite
      project.removeSprite(project.sprites[1].id)
      await flushPromises()

      expect(editorState.selectedSprite).toBe(project.sprites[0])

      editorState.dispose()
    })

    it('should auto-select first sound when current selection becomes invalid', async () => {
      const project = makeProjectWithResources()
      const editorState = makeEditorState(project)

      // Select second sound
      editorState.selectSound(project.sounds[1].id)
      await flushPromises()
      expect(editorState.stageState.selectedSound).toBe(project.sounds[1])

      // Remove the selected sound
      project.removeSound(project.sounds[1].id)
      await flushPromises()
      expect(editorState.stageState.selectedSound).toBe(project.sounds[0])
      expect(editorState.selected).toEqual({
        type: 'stage',
        stageSelected: {
          type: 'sounds',
          sound: project.sounds[0]
        }
      } satisfies Selected)

      editorState.dispose()
    })

    it('should handle project with no sprites gracefully', async () => {
      const project = makeEmptyProject()
      const editorState = makeEditorState(project)

      editorState.select({ type: 'sprite' })
      await flushPromises()

      expect(editorState.selected.type).toBe('sprite')
      expect(editorState.selectedSprite).toBeNull()
      expect(editorState.spriteState).toBeNull()

      editorState.dispose()
    })

    it('should handle project with no sounds gracefully', async () => {
      const project = makeEmptyProject()
      const editorState = makeEditorState(project)

      editorState.selectSound('missing-sound-id')
      await flushPromises()

      expect(editorState.selected).toEqual({
        type: 'stage',
        stageSelected: {
          type: 'sounds',
          sound: null
        }
      } satisfies Selected)
      expect(editorState.stageState.selectedSound).toBeNull()

      editorState.dispose()
    })

    it('should handle adding new sprites correctly', async () => {
      const project = makeEmptyProject()
      const editorState = makeEditorState(project)

      // Initially no sprite selected
      expect(editorState.selectedSprite).toBeNull()

      // Add a sprite
      const newSprite = new Sprite(new FS(), 'newSprite')
      project.addSprite(newSprite)
      await flushPromises()

      expect(editorState.selectedSprite).toBe(newSprite)

      editorState.dispose()
    })

    it('should handle adding new sounds correctly', async () => {
      const project = makeEmptyProject()
      const editorState = makeEditorState(project)

      editorState.selectSound('missing-sound-id')

      // Initially no sound selected
      expect(editorState.stageState.selectedSound).toBeNull()

      // Add a sound
      const newSound = new Sound(new FS(), 'newSound', mockFile())
      project.addSound(newSound)
      await flushPromises()

      expect(editorState.stageState.selectedSound).toBe(newSound)

      editorState.dispose()
    })

    it('should preserve in-sprite type selection when switching between sprites', async () => {
      const project = makeProjectWithResources()
      const editorState = makeEditorState(project)

      editorState.selectSprite(project.sprites[0].id)
      editorState.spriteState!.select('costumes')
      await flushPromises()

      expect(editorState.selected).toEqual({
        type: 'sprite',
        sprite: project.sprites[0],
        spriteSelected: {
          type: 'costumes',
          costume: project.sprites[0].costumes[0]
        }
      } satisfies Selected)

      editorState.selectSprite(project.sprites[1].id)
      await flushPromises()

      expect(editorState.selected).toEqual({
        type: 'sprite',
        sprite: project.sprites[1],
        spriteSelected: {
          type: 'costumes',
          costume: project.sprites[1].costumes[0]
        }
      } satisfies Selected)

      editorState.spriteState!.select('code')
      editorState.selectSprite(project.sprites[0].id)
      await flushPromises()

      expect(editorState.selected).toEqual({
        type: 'sprite',
        sprite: project.sprites[0],
        spriteSelected: {
          type: 'code'
        }
      } satisfies Selected)

      editorState.spriteState!.select('animations')
      editorState.selectSprite(project.sprites[1].id)
      await flushPromises()

      expect(editorState.selected).toEqual({
        type: 'sprite',
        sprite: project.sprites[1],
        spriteSelected: {
          type: 'animations',
          animation: null // No animations in `sprite[1]`, should default to null
        }
      } satisfies Selected)

      editorState.dispose()
    })
  })

  describe('error handling', () => {
    it('should throw error for invalid target type in select', () => {
      const project = makeProjectWithResources()
      const editorState = makeEditorState(project)

      expect(() => {
        editorState.select({ type: 'invalid' } as any)
      }).toThrow('Unknown target type: invalid')

      editorState.dispose()
    })

    it('should throw error for invalid target type in selectByName', () => {
      const project = makeProjectWithResources()
      const editorState = makeEditorState(project)

      expect(() => {
        editorState.selectByName({ type: 'invalid' } as any)
      }).toThrow('Unknown target type: invalid')

      editorState.dispose()
    })

    it('should throw error when trying to select costume without sprite state', async () => {
      const project = makeEmptyProject() // Project with no sprites
      const editorState = makeEditorState(project)

      expect(() => {
        editorState.selectCostume('non-existent-sprite-id', 'costume-id')
      }).toThrow('Sprite state expected')

      editorState.dispose()
    })

    it('should throw error when trying to select animation without sprite state', async () => {
      const project = makeEmptyProject() // Project with no sprites
      const editorState = makeEditorState(project)

      expect(() => {
        editorState.selectAnimation('non-existent-sprite-id', 'animation-id')
      }).toThrow('Sprite state expected')

      editorState.dispose()
    })
  })

  describe('disposal', () => {
    it('should dispose all resources correctly', () => {
      const project = makeProjectWithResources()
      const editorState = makeEditorState(project)
      editorState.selectAnimation(project.sprites[0].id, project.sprites[0].animations[0].id)

      // Ensure runtime and editing are created
      expect(editorState.runtime).toBeDefined()
      expect(editorState.editing).toBeDefined()

      // Mock dispose methods to verify they're called
      const runtimeDispose = vi.spyOn(editorState.runtime, 'dispose')
      const editingDispose = vi.spyOn(editorState.editing, 'dispose')
      const stageStateDispose = vi.spyOn(editorState.stageState, 'dispose')
      const spriteStateDispose = vi.spyOn(editorState.spriteState!, 'dispose')
      const animationsStateDispose = vi.spyOn(editorState.spriteState!.animationsState, 'dispose')

      editorState.dispose()

      expect(runtimeDispose).toHaveBeenCalled()
      expect(editingDispose).toHaveBeenCalled()
      expect(stageStateDispose).toHaveBeenCalled()
      expect(spriteStateDispose).toHaveBeenCalled()
      expect(animationsStateDispose).toHaveBeenCalled()
    })
  })
})
