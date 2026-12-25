import { nextTick } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { GameProject } from '@/models/game/project'
import { mockFile } from '@/models/common/test'
import { TimeoutException } from '@/utils/exception'
import Mutex from '@/utils/mutex'
import { createEditorFlush } from '../common/flush'
import { EditingMode, type Editing } from '../common/editing'
import { ThumbnailUpdater } from './thumbnail-updater'

describe('ThumbnailUpdater', () => {
  const setup = () => {
    const project = new GameProject()
    const updater = new ThumbnailUpdater(project)
    updater.disposeOnSignal(project.getSignal())
    return { project, updater }
  }
  afterEach(() => vi.useRealTimers())

  it('lets an explicit cover replace a queued capture', async () => {
    const { project, updater } = setup()
    const take = vi.fn(async () => mockFile('obsolete.png'))
    updater.bindScreenshotTaker(take)
    project.stage.setCode('println "edit"')
    await nextTick()
    const cover = mockFile('selected.png')
    project.setThumbnail(cover)
    await nextTick()
    await updater.flush()
    expect(project.export().metadata.thumbnail).toBe(cover)
    expect(take).not.toHaveBeenCalled()
    project.dispose()
  })

  it('ignores a late result after a cover was imported', async () => {
    const { project, updater } = setup()
    const cover = mockFile('imported.png')
    updater.bindScreenshotTaker(async () => {
      project.setMetadata({ thumbnail: cover })
      return mockFile('obsolete.png')
    })
    await updater.flush()
    expect(project.thumbnail).toBe(cover)
    project.dispose()
  })

  it('cancels on unbind and accepts a new viewer', async () => {
    const { project, updater } = setup()
    let signal!: AbortSignal
    const unbind = updater.bindScreenshotTaker((_, s) => {
      signal = s
      return new Promise(() => {})
    })
    const pending = updater.flush()
    unbind()
    await pending
    expect(signal.aborted).toBe(true)
    const cover = mockFile('new.png')
    const detach = updater.bindScreenshotTaker(async () => cover)
    await updater.flush()
    detach()
    expect(project.export().metadata.thumbnail).toBe(cover)
    project.dispose()
  })

  it('waits for the replacement capture when the game changes during a flush', async () => {
    const { project, updater } = setup()
    const current = mockFile('current.png')
    const take = vi.fn(async () => current).mockImplementationOnce(() => new Promise(() => {}))
    updater.bindScreenshotTaker(take)
    const flush = updater.flush()
    project.stage.setCode('println "new"')
    await flush
    expect(take).toHaveBeenCalledTimes(2)
    expect(project.thumbnail).toBe(current)
    project.dispose()
  })

  it('finishes an explicit export with the previous cover after a timeout', async () => {
    vi.useFakeTimers()
    const { project, updater } = setup()
    const cover = mockFile('existing.png')
    project.setThumbnail(cover)
    const editing: Editing = {
      project,
      mutex: new Mutex(),
      mode: EditingMode.EffectFree,
      dirty: false,
      saving: false,
      savingError: null,
      getSignal: () => project.getSignal(),
      loadProject: vi.fn(),
      startEditing: vi.fn(),
      resetDirty: vi.fn(),
      flushSaving: vi.fn(),
      dispose: vi.fn()
    }
    const editor = createEditorFlush(editing, () => updater.flush())
    let signal!: AbortSignal
    updater.bindScreenshotTaker((_, s) => {
      signal = s
      return new Promise(() => {})
    })
    project.stage.setCode('println "edit"')
    const exported = editor.export()
    await vi.advanceTimersByTimeAsync(2999)
    expect(signal.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect((await exported).metadata.thumbnail).toBe(cover)
    expect(signal.reason).toBeInstanceOf(TimeoutException)
    expect(editing.flushSaving).not.toHaveBeenCalled()
    project.dispose()
  })
})
