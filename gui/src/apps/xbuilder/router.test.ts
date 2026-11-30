import { describe, expect, it } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'

import { repeatableParamToPathSegments } from '@/utils/route'
import { getProjectEditorRoute } from './router'

function makeRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/editor/:owner/:name/:inEditorPath*', component: { render: () => null } }
    ]
  })
}

describe('Course Editor routes', () => {
  it('builds links with encoded identifiers and decoded path segments', () => {
    const router = makeRouter()
    const link = getProjectEditorRoute('s/a', 'c b') + '/project/sprites/A%2FB/code?series=42'
    const resolved = router.resolve(link)
    expect(resolved.params.owner).toBe('s/a')
    expect(resolved.params.name).toBe('c b')
    expect(repeatableParamToPathSegments(resolved.params.inEditorPath)).toEqual([
      'project',
      'sprites',
      'A/B',
      'code'
    ])
    expect(resolved.query.series).toBe('42')
  })
})
