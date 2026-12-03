import { describe, expect, it } from 'vitest'
import { courseViews, getViewPath, resolveView } from './course-views'

describe('resolveView', () => {
  it('opens each view at its own path', () => {
    for (const view of courseViews) {
      const path = getViewPath(view)
      const resolved = resolveView(path)
      expect(resolved.open.view).toBe(view)
      expect(resolved.path).toEqual(path)
    }
  })

  it('hands the rest of a project path to the Project Editor', () => {
    expect(resolveView(['project', 'sprites', 'Lita', 'code'])).toEqual({
      open: { view: 'project' },
      path: ['project', 'sprites', 'Lita', 'code']
    })
  })

  it('normalizes paths within non-project views', () => {
    expect(resolveView(['videos', 'step-to'])).toEqual({ open: { view: 'videos' }, path: ['videos'] })
    expect(resolveView(['program', 'extra'])).toEqual({ open: { view: 'program' }, path: ['program'] })
  })

  it('opens the course settings for an unknown view', () => {
    expect(resolveView(['unknown'])).toEqual({ open: { view: 'course' }, path: [] })
  })
})
