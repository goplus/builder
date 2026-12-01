import type { PlaygroundCourse } from '@/apis/course'
import { createFileWithUniversalUrl, getFiles } from '@/models/common/cloud'
import { PlaygroundCourseProject } from '@/models/playground-course/project'

/** Adapt the series management editor's Course record to the shared authoring model. */
export function legacyCourseMetadata(course: PlaygroundCourse) {
  return {
    id: course.id,
    owner: course.owner,
    displayName: course.title,
    thumbnail: course.thumbnail === '' ? null : createFileWithUniversalUrl(course.thumbnail),
    createdAt: course.createdAt,
    updatedAt: course.updatedAt
  }
}

export async function loadLegacyCourse(course: PlaygroundCourse, signal: AbortSignal) {
  const project = new PlaygroundCourseProject()
  try {
    await project.load({ metadata: legacyCourseMetadata(course), files: getFiles(course.content) }, signal)
    return project
  } catch (error) {
    project.dispose()
    throw error
  }
}
