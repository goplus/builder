import { flushPromises } from '@vue/test-utils'
import { nextTick } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Mutex from '@/utils/mutex'
import { FS } from '@/models/common/fs'
import { GameProject } from '@/models/game/project'
import { mockFile } from '@/models/common/test'
import { TimeoutException } from '@/utils/exception'
import { makeSignedInMock } from '@/stores/user/test'
import { GameEditorState } from './index'
import { CloudEditing } from '../../common/editing'
import { ThumbnailUpdater } from './thumbnail-updater'

describe('ThumbnailUpdater', () => {
  const setup = () => {
    const project = new GameProject(new FS())
    const mutex = new Mutex()
    const updater = new ThumbnailUpdater(project, mutex)
    updater.disposeOnSignal(project.getSignal())
    updater.update({ isInit: true, signal: project.getSignal() })
    return { project, updater, mutex }
  }
  afterEach(() => vi.useRealTimers())

  it.each(['keep', 'replace', 'dispose'])('checks the cover under the session lock (%s)', async (change) => {
    const { project, updater, mutex } = setup()
    const cover = mockFile('capture.png')
    const manual = mockFile('manual.png')
    updater.bindScreenshotTaker(async () => cover)
    const unlock = await mutex.lock()
    const pending = updater.flush()
    await flushPromises()
    expect(project.thumbnail).toBeNull()
    if (change === 'replace') project.setThumbnail(manual)
    if (change === 'dispose') updater.dispose()
    unlock()
    await pending
    expect(project.thumbnail).toBe(change === 'keep' ? cover : change === 'replace' ? manual : null)
    project.dispose()
  })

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
      project.setThumbnail(cover)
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
    const round = new AbortController()
    updater.update({ isInit: false, signal: round.signal })
    const flush = updater.flush()
    project.stage.setCode('println "new"')
    round.abort()
    updater.update({ isInit: false, signal: project.getSignal() })
    await Promise.all([flush, updater.flush()])
    expect(take).toHaveBeenCalledTimes(2)
    expect(project.thumbnail).toBe(current)
    project.dispose()
  })

  it('finishes an explicit export with the previous cover after a timeout', async () => {
    vi.useFakeTimers()
    const project = new GameProject(new FS())
    const cover = mockFile('existing.png')
    project.setThumbnail(cover)
    const editing = new CloudEditing(project, () => true, {
      confirmDiscardOtherBackup: vi.fn(),
      confirmDiscardStaleBackup: vi.fn(),
      openProject: vi.fn()
    })
    editing.disposeOnSignal(project.getSignal())
    editing.init()
    vi.spyOn(editing, 'flushSaving')
    const editor = new GameEditorState(project, editing, null, makeSignedInMock(null), () => true)
    editor.disposeOnSignal(project.getSignal())
    let signal!: AbortSignal
    editor.bindScreenshotTaker((_, s) => {
      signal = s
      return new Promise(() => {})
    })
    await editing.history.doAction({ name: { en: 'Edit', zh: '编辑' } }, () => project.stage.setCode('println "edit"'))
    const exported = editor.exportProject()
    await vi.advanceTimersByTimeAsync(2999)
    expect(signal.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect((await exported).metadata.thumbnail).toBe(cover)
    expect(signal.reason).toBeInstanceOf(TimeoutException)
    expect(editing.flushSaving).not.toHaveBeenCalled()
    project.dispose()
  })
})
