import { expect, it } from 'vitest'
import { validateGuidedCourseEntrypoint } from './guided-entrypoint'

it.each(['/', '/editor/curator/work/sprites/Lita/code?tab=1#intro'])('accepts the XBuilder path %s', (path) => {
  expect(validateGuidedCourseEntrypoint(path)).toBeNull()
})

it.each(['', 'explore', '//example.com/lesson', '/\\example.com/lesson', '//['])(
  'shows a validation error for %j',
  (entrypoint) => {
    expect(validateGuidedCourseEntrypoint(entrypoint)).not.toBeNull()
  }
)
