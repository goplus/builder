import type { PlaygroundCourseProject } from '@/models/playground-course/project'
import { History } from '@/components/editor/history'

export function createCourseHistory(project: PlaygroundCourseProject) {
  return new History({
    mutex: project.mutex,
    exportFiles: () => project.exportFiles(),
    loadFiles: (files) => project.restoreHistoryFiles(files)
  })
}
