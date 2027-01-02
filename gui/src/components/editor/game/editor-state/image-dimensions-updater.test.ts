import { flushPromises } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import Mutex from '@/utils/mutex'
import { FS } from '@/models/common/fs'
import { Backdrop } from '@/models/game/backdrop'
import { Costume } from '@/models/game/costume'
import { GameProject } from '@/models/game/project'
import * as files from '@/models/common/file'
import { mockFile } from '@/models/common/test'
import { ImageDimensionsUpdater } from './image-dimensions-updater'

afterEach(() => vi.restoreAllMocks())

it.each([Costume, Backdrop])('clears or reuses the replacement file size in %s', (Model) => {
  const known = mockFile('known.png')
  known.meta.imgSize = { width: 40, height: 30 }
  const image = new Model(new FS(), 'image', known)
  expect(image.rawSize).toEqual(known.meta.imgSize)
  image.setImg(mockFile('unknown.png'))
  expect(image.rawSize).toBeNull()
  image.setImg(known)
  expect(image.rawSize).toEqual(known.meta.imgSize)
})

it.each(['keep', 'replace', 'dispose'])('rechecks the image after waiting for an edit (%s)', async (change) => {
  const project = new GameProject(new FS())
  const backdrop = new Backdrop(new FS(), 'forest', mockFile('old.png'))
  project.stage.addBackdrop(backdrop)
  const mutex = new Mutex()
  const size = { width: 10, height: 20 }
  vi.spyOn(files, 'getImageSize').mockResolvedValue(size)
  const controller = new AbortController()
  const unlock = await mutex.lock()
  const updater = new ImageDimensionsUpdater(project, mutex)
  updater.update({ isInit: true, signal: controller.signal })
  await flushPromises()
  expect(backdrop.rawSize).toBeNull()
  if (change === 'replace') {
    const next = mockFile('new.png')
    next.meta.imgSize = { width: 40, height: 30 }
    backdrop.setImg(next)
  }
  if (change === 'dispose') controller.abort()
  unlock()
  await flushPromises()
  expect(backdrop.rawSize).toEqual(change === 'keep' ? size : change === 'replace' ? { width: 40, height: 30 } : null)
  controller.abort()
  project.dispose()
})

it('shares an image read across edits and retries after a failed read', async () => {
  const project = new GameProject(new FS())
  const backdrop = new Backdrop(new FS(), 'forest', mockFile('forest.png'))
  project.stage.addBackdrop(backdrop)
  const updater = new ImageDimensionsUpdater(project, new Mutex())
  const size = { width: 10, height: 20 }
  const read = vi.spyOn(files, 'getImageSize').mockRejectedValueOnce(new Error('Failed')).mockResolvedValue(size)
  updater.update({ isInit: true, signal: project.getSignal() })
  await flushPromises()
  expect(backdrop.rawSize).toBeNull()

  const previous = new AbortController()
  updater.update({ isInit: false, signal: previous.signal })
  previous.abort()
  updater.update({ isInit: false, signal: project.getSignal() })
  await flushPromises()
  expect(read).toHaveBeenCalledTimes(2)
  expect(backdrop.rawSize).toEqual(size)
  project.dispose()
})

it('flushes without waiting for an image and preserves the replacement file cache', async () => {
  const project = new GameProject(new FS())
  const backdrop = new Backdrop(new FS(), 'forest', mockFile('old.png'))
  project.stage.addBackdrop(backdrop)
  const read = vi.spyOn(files, 'getImageSize').mockImplementationOnce(() => new Promise(() => {}))
  const updater = new ImageDimensionsUpdater(project, new Mutex())
  const first = new AbortController()
  updater.update({ isInit: true, signal: first.signal })
  await updater.flush()
  const current = mockFile('current.png')
  current.meta.imgSize = { width: 60, height: 40 }
  backdrop.setImg(current)
  first.abort()
  updater.update({ isInit: false, signal: project.getSignal() })
  expect(read).toHaveBeenCalledOnce()
  expect(backdrop.rawSize).toEqual(current.meta.imgSize)
  project.dispose()
})
