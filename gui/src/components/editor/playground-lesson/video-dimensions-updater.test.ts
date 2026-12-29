import { flushPromises } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import { fromText } from '@/models/common/file'
import { PlaygroundLessonProject } from '@/models/playground-lesson/project'
import { Video } from '@/models/playground-lesson/video'
import Mutex from '@/utils/mutex'
import { readVideoDimensions } from '@/utils/video'
import { VideoDimensionsUpdater } from './video-dimensions-updater'

vi.mock('@/utils/video', () => ({ readVideoDimensions: vi.fn() }))

it.each(['keep', 'replace', 'dispose'])('rechecks the video after waiting for an edit (%s)', async (change) => {
  const project = new PlaygroundLessonProject()
  const video = new Video('intro', fromText('intro.mp4', 'video'))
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
  await updater.flush()
  if (change === 'keep') {
    expect(video.aspectRatio).toBe(4 / 3)
    expect(video.file.meta.videoSize).toEqual(size)
    video.setFile(fromText('other.mp4', 'other'))
  }
  expect(video.width).toBeNull()
  controller.abort()
  project.dispose()
})

it('keeps failed extraction optional and retries when the editor reopens', async () => {
  const project = new PlaygroundLessonProject()
  const video = new Video('intro', fromText('intro.mp4', 'video'))
  project.addVideo(video)
  vi.mocked(readVideoDimensions)
    .mockRejectedValueOnce(new Error('Unavailable'))
    .mockResolvedValueOnce({ width: 640, height: 480 })
  const session = new AbortController()
  const first = new VideoDimensionsUpdater(project, new Mutex())
  first.update({ isInit: true, signal: session.signal })
  await first.flush()
  expect(video.aspectRatio).toBeNull()
  session.abort()
  const second = new VideoDimensionsUpdater(project, new Mutex())
  second.update({ isInit: true, signal: project.getSignal() })
  await second.flush()
  expect(video.width).toBe(640)
  project.dispose()
})
