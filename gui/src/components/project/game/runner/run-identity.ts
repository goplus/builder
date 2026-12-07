import { inject, provide, toValue, type InjectionKey, type MaybeRefOrGetter } from 'vue'

/**
 * Identifies what a project run belongs to, such as a project or a course.
 * The runtime keeps per-run data, like `runstate` entries, apart by it.
 */
export type RunIdentity = string

const runIdentityKey: InjectionKey<() => RunIdentity | null> = Symbol('run-identity')

/** Returns null when the project has no ID. */
export function getProjectRunIdentity(projectID: string | null | undefined): RunIdentity | null {
  return projectID ? `project:${projectID}` : null
}

/** Returns null when the course has no ID. */
export function getCourseRunIdentity(courseID: string | null | undefined): RunIdentity | null {
  return courseID ? `course:${courseID}` : null
}

/**
 * Provides the run identity for project runners in this subtree, in place of their projects' own.
 * When it is null, the runners use their projects' identities.
 */
export function useProvideRunIdentity(identity: MaybeRefOrGetter<RunIdentity | null>) {
  provide(runIdentityKey, () => toValue<RunIdentity | null>(identity))
}

/** Returns a getter for the run identity provided by an ancestor, which returns null if there is none. */
export function useInjectRunIdentity() {
  const getIdentity = inject(runIdentityKey, null)
  return () => getIdentity?.() ?? null
}
