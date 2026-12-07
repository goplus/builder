import { inject, provide, toValue, type InjectionKey, type MaybeRefOrGetter } from 'vue'

/**
 * Identifies what a project run belongs to, such as a project or a course.
 * The runtime keeps per-run data, like `runstate` entries, apart by it.
 */
export type RunIdentity = string

const runIdentityKey: InjectionKey<() => RunIdentity | null> = Symbol('run-identity')

export function getProjectRunIdentity(projectID: string): RunIdentity {
  return `project:${projectID}`
}

export function getCourseRunIdentity(courseID: string): RunIdentity {
  return `course:${courseID}`
}

/** Provides the run identity for project runners in this subtree, in place of their projects' own. */
export function useProvideRunIdentity(identity: MaybeRefOrGetter<RunIdentity | null>) {
  provide(runIdentityKey, () => toValue<RunIdentity | null>(identity))
}

/** Gets the run identity provided by an ancestor, or null if there is none. */
export function useInjectRunIdentity() {
  const getIdentity = inject(runIdentityKey, null)
  return () => getIdentity?.() ?? null
}
