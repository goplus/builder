import { watch } from 'vue'
import type { PlaygroundLessonProject } from '@/models/playground-lesson/project'
import { getCleanupSignal } from '@/utils/disposable'

/** Read missing dimensions in the background. Explicit exports can wait for the current batch. */
export function startVideoDimensionsUpdate(project: PlaygroundLessonProject, signal: AbortSignal) {
  let pending: Promise<void[]>
  const stop = watch(
    () => project.videos.map((video) => video.file),
    (_, __, onCleanup) => {
      const batch = getCleanupSignal(onCleanup)
      pending = Promise.all(project.videos.map((video) => video.ensureDimensions(batch)))
    },
    { immediate: true }
  )
  signal.addEventListener('abort', stop, { once: true })
  return () => pending
}
