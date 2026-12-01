import { describe, expect, it } from 'vitest'
import { fromConfig, fromText, toConfig } from '@/models/common/file'
import { getGuidedExample, rewriteGuidedExample } from './course-series-examples'

describe('Guided example projects', () => {
  it('resolves editor paths and moves only their project identity', async () => {
    const entrypoint = '/editor/author/Moon%20Game/sprites/Lita/code?tab=1#intro'
    expect(getGuidedExample(entrypoint)).toEqual({ owner: 'author', name: 'Moon Game' })
    const files = {
      'index.json': fromConfig('index.json', { entrypoint, other: 3 }),
      'prompt.md': fromText('prompt.md', entrypoint)
    }
    const project = { metadata: {}, files }
    const moved = await rewriteGuidedExample(project, () => ({ owner: 'reader', name: 'Moon Game-2' }))
    expect(await toConfig(moved.files['index.json']!)).toEqual({
      entrypoint: '/editor/reader/Moon%20Game-2/sprites/Lita/code?tab=1#intro',
      other: 3
    })
    expect(moved.files['prompt.md']).toBe(files['prompt.md'])
    expect(await rewriteGuidedExample(project, () => undefined)).toBe(project)
  })

  it.each([
    '/',
    '/explore',
    '/editor/author',
    '/editor/author/foo%',
    '/project/author/example',
    '//example.org/editor/author/example'
  ])('keeps the original starting page %s', (entrypoint) => expect(getGuidedExample(entrypoint)).toBeNull())
})
