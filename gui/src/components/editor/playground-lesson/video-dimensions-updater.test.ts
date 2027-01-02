import { flushPromises } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import { FS } from '@/models/common/fs'
import { fromText } from '@/models/common/file'
import { PlaygroundLessonProject } from '@/models/playground-lesson/project'
import { Video } from '@/models/playground-lesson/video'
import Mutex from '@/utils/mutex'
import { readVideoDimensions } from '@/utils/video'
import { deferred } from '../common/test'
import { VideoDimensionsUpdater } from './video-dimensions-updater'

vi.mock('@/utils/video', () => ({ readVideoDimensions: vi.fn() }))

it.each(['keep', 'replace', 'dispose'])('rechecks the video after waiting for an edit (%s)', async (change) => {
  const project = new PlaygroundLessonProject(new FS())
  const video = new Video(new FS(), 'intro', fromText('intro.mp4', 'video'))
  project.addVideo(video)
  const mutex = new Mutex()
  const size = { width: 640, height: 480 }
  vi.mocked(readVideoDimensions).mockResolvedValueOnce(size).mockRejectedValue(new Error('Unavailable'))
  const unlock = await mutex.lock()
  const controller = new AbortController()
  const updater = new VideoDimensionsUpdater(project, mutex)
  updater.update({ isInit: true, signal: controller.signal })
  await flushPromises()
  expect(video.aspectRatio).toBeNull()
  if (change === 'replace') video.setFile(fromText('other.mp4', 'other'))
  if (change === 'dispose') controller.abort()
  unlock()
  await flushPromises()
  if (change === 'keep') {
    expect(video.aspectRatio).toBe(4 / 3)
    expect(video.file.meta.videoSize).toEqual(size)
    video.setFile(fromText('other.mp4', 'other'))
  }
  expect(video.width).toBeNull()
  controller.abort()
  project.dispose()
})

it('reuses a running read even after the previous round stopped waiting', async () => {
  const project = new PlaygroundLessonProject(new FS())
  const video = new Video(new FS(), 'intro', fromText('intro.mp4', 'video'))
  project.addVideo(video)
  const size = deferred<{ width: number; height: number }>()
  const read = vi.mocked(readVideoDimensions).mockClear().mockReturnValueOnce(size.promise)
  const updater = new VideoDimensionsUpdater(project, new Mutex())
  const first = new AbortController()
  updater.update({ isInit: true, signal: first.signal })
  first.abort()
  await flushPromises()
  updater.update({ isInit: false, signal: project.getSignal() })
  await updater.flush()
  expect(video.aspectRatio).toBeNull()
  size.resolve({ width: 640, height: 480 })
  await flushPromises()
  expect(read).toHaveBeenCalledOnce()
  expect(video.aspectRatio).toBe(4 / 3)
  project.dispose()
})

it('keeps failed extraction optional and retries when the editor reopens', async () => {
  const project = new PlaygroundLessonProject(new FS())
  const video = new Video(new FS(), 'intro', fromText('intro.mp4', 'video'))
  project.addVideo(video)
  vi.mocked(readVideoDimensions)
    .mockRejectedValueOnce(new Error('Unavailable'))
    .mockResolvedValueOnce({ width: 640, height: 480 })
  const session = new AbortController()
  const first = new VideoDimensionsUpdater(project, new Mutex())
  first.update({ isInit: true, signal: session.signal })
  await flushPromises()
  expect(video.aspectRatio).toBeNull()
  session.abort()
  const second = new VideoDimensionsUpdater(project, new Mutex())
  second.update({ isInit: true, signal: project.getSignal() })
  await flushPromises()
  expect(video.width).toBe(640)
  project.dispose()
})
