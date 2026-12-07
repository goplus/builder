import { describe, expect, it } from 'vitest'

import { getCourseRunIdentity, getProjectRunIdentity } from './run-identity'

describe('run identity', () => {
  it('identifies projects and courses by ID', () => {
    expect(getProjectRunIdentity('42')).toBe('project:42')
    expect(getCourseRunIdentity('7')).toBe('course:7')
  })

  it('has no identity without an ID', () => {
    for (const id of ['', null, undefined]) {
      expect(getProjectRunIdentity(id)).toBeNull()
      expect(getCourseRunIdentity(id)).toBeNull()
    }
  })
})
