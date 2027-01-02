import { createDirectUploadTask } from 'qiniu-js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createUploadSession } from '@/apis/file'
import { FS } from '@/models/common/fs'
import { cloudFileHelpers } from '@/models/common/cloud/file'
import { GameProject } from '@/models/game/project'
import { Sprite } from '@/models/game/sprite'
import { loadProjectSnapshot, saveProjectSnapshot } from './project-snapshot'

vi.mock('qiniu-js', () => ({
  createDirectUploadTask: vi.fn()
}))

vi.mock('@/apis/file', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/apis/file')>()),
  createUploadSession: vi.fn()
}))

/** Uploads to a fake Kodo bucket, keyed by file name, and serves uploaded objects via `fetch`. */
function mockKodo() {
  const objects = new Map<string, ArrayBuffer>()
  vi.mocked(createUploadSession).mockResolvedValue({
    token: 'token',
    expiresAt: '2099-01-01T00:00:00Z',
    maxSize: 20 * 1024 * 1024,
    bucket: 'test',
    region: 'z0'
  })
  vi.mocked(createDirectUploadTask).mockImplementation((source) => {
    const { data, filename } = source as { data: ArrayBuffer; filename: string }
    const key = `files/${filename}`
    objects.set(key, data)
    return {
      start: vi.fn(),
      cancel: vi.fn(),
      onError: vi.fn(),
      onComplete: vi.fn((callback) => callback(JSON.stringify({ key, hash: key })))
    } as unknown as ReturnType<typeof createDirectUploadTask>
  })
  const fetchDataUrl = globalThis.fetch
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input)
    if (url.startsWith('data:')) return fetchDataUrl(input, init)
    const object = objects.get(url.replace('https://assets.test/', ''))
    if (object == null) return new Response(null, { status: 404 })
    return new Response(object)
  })
  return objects
}

describe('project snapshot', () => {
  beforeEach(() => {
    cloudFileHelpers.setConfig({ baseUrl: 'https://assets.test', bucket: 'test' })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.clearAllMocks()
    cloudFileHelpers.clearUniversalUrlCache()
  })

  it('saves the files to Kodo and loads them back', async () => {
    const objects = mockKodo()
    const project = new GameProject(new FS())
    const sprite = new Sprite(new FS(), 'Rocket')
    sprite.setCode('onStart => { say "hi" }')
    project.addSprite(sprite)

    const url = await saveProjectSnapshot(project.export().files)

    expect(url).toBe('kodo://test/files/project-snapshot.json')
    expect([...objects.keys()]).toEqual(['files/project-snapshot.json'])
    const loaded = new GameProject(new FS())
    await loaded.load({ metadata: loaded.export().metadata, files: await loadProjectSnapshot(url) })
    expect(loaded.sprites.map((sprite) => sprite.name)).toEqual(['Rocket'])
    expect(loaded.sprites[0].code).toBe('onStart => { say "hi" }')
  })
})
