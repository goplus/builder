import { readFile } from 'node:fs/promises'
import { expect, it, onTestFinished, vi } from 'vitest'
import { createDefaultProject } from './default-project'

it('loads the bundled Game project template', async () => {
  const fetchAsset = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string) => {
    const asset = new URL(url, window.location.href)
    if (asset.protocol === 'data:') return fetchAsset(url)
    const content = await readFile('.' + decodeURIComponent(asset.pathname))
    return new Response(new Uint8Array(content))
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })

  const project = await createDefaultProject('test-owner', 'template-test', [])
  onTestFinished(() => project.dispose())
  expect(project.stage.backdrops.map((backdrop) => backdrop.name)).toEqual(['grass'])
  expect(project.sprites.map((sprite) => sprite.name)).toEqual(['Squirrel'])
  expect(project.sounds.map((sound) => sound.name)).toContain('grass footsteps')
})
