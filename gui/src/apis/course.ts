import { client, type FileCollection } from './common'
import type { CourseKind } from './course-series'

/** The way a Course is delivered to the learner. */
export type { CourseKind } from './course-series'

export type CourseBase = {
  /** Unique identifier */
  id: string
  /** Username of the course's owner */
  owner: string
  /** Selects the Course content shape and learning flow. */
  kind: CourseKind
  /** Title of the course */
  title: string
  /** Universal URL of the course's thumbnail image */
  thumbnail: string
  createdAt: string
  updatedAt: string
}

export type GuidedCourse = CourseBase & {
  kind: 'guided'
  content: {
    /** Starting URL of the guided course */
    entrypoint: string
    /** Prompt for the Tutorial Copilot */
    prompt: string
  }
}

export type PlaygroundCourse = CourseBase & {
  kind: 'playground'
  /** Authored Tutorial-project files loaded into a session-local project for the learner. */
  content: FileCollection
}

export type Course = GuidedCourse | PlaygroundCourse

export function isGuidedCourse(course: Course): course is GuidedCourse {
  return course.kind === 'guided'
}

export function isPlaygroundCourse(course: Course): course is PlaygroundCourse {
  return course.kind === 'playground'
}

/** Current unsaved Playground Course content used to generate its Copilot context. */
export type GeneratePlaygroundCourseCopilotContextParams = {
  title: string
  thumbnail: string
  content: FileCollection
}

export type GeneratePlaygroundCourseCopilotContextResult = {
  copilotContext: string
}

/** Generates an editable Copilot context for an unsaved Playground Course. */
// The response waits for the model, which the server bounds at two minutes. A little longer here, so that a slow
// generation ends with the server's answer rather than a client timeout.
const copilotContextTimeout = 150 * 1000

export function generatePlaygroundCourseCopilotContext(
  params: GeneratePlaygroundCourseCopilotContextParams,
  signal?: AbortSignal
) {
  return client.post('/user/courses/playground/copilot-context', params, {
    signal,
    timeout: copilotContextTimeout
  }) as Promise<GeneratePlaygroundCourseCopilotContextResult>
}
