import { createApp } from 'vue'
import { describe, expect, it } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'

import { repeatableParamToPathSegments } from '@/utils/route'
import { getLocalProjectEditorRoute, getProjectEditorRoute, initRouter } from './router'

function makeRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/editor/:owner/:name/:inEditorPath*', component: { render: () => null } }]
  })
}

describe('Editor and lesson routes', () => {
  it('opens the local editor with or without an editor subpath', async () => {
    const router = initRouter(createApp({ render: () => null }))
    await router.isReady()
    const entry = getLocalProjectEditorRoute()
    expect(entry).toBe('/local-editor')
    const nested = router.resolve(entry + '/sprites/A%2FB/code')
    expect(nested.matched[0]).toBe(router.resolve(entry).matched[0])
    expect(nested.params.inEditorPath).toEqual(['sprites', 'A/B', 'code'])
  })

  it('resolves the project edit URL to the same editor with the same props', async () => {
    const router = initRouter(createApp({ render: () => null }))
    await router.isReady()
    const query = '?course=42'
    const alias = router.resolve('/project/s%2Fa/c%20b/edit' + query)
    const editor = router.resolve('/editor/s%2Fa/c%20b' + query)
    expect(alias.matched[0].aliasOf).toBe(editor.matched[0])
    expect(alias.params).toEqual(editor.params)

    const subpath = '/project/sprites/A%2FB/code'
    const nested = router.resolve('/project/s%2Fa/c%20b/edit' + subpath + query)
    expect(nested.params).toEqual({
      ownerNameInput: 's/a',
      projectNameInput: 'c b',
      inEditorPath: ['project', 'sprites', 'A/B', 'code']
    })
    expect(nested.query.course).toBe('42')
    expect(nested.matched[0].components?.default).toBe(editor.matched[0].components?.default)
  })

  it('builds links with encoded identifiers and decoded path segments', () => {
    const router = makeRouter()
    const link = getProjectEditorRoute('s/a', 'c b') + '/project/sprites/A%2FB/code?course=42'
    const resolved = router.resolve(link)
    expect(resolved.params.owner).toBe('s/a')
    expect(resolved.params.name).toBe('c b')
    expect(repeatableParamToPathSegments(resolved.params.inEditorPath)).toEqual(['project', 'sprites', 'A/B', 'code'])
    expect(resolved.query.course).toBe('42')
  })
})
