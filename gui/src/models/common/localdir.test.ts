import { afterEach, expect, it, vi } from 'vitest'
import { LocalDirectory } from './localdir'
import { toText } from '@/models/common/file'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('observes recursively and polls while visible if the observer fails', async () => {
  vi.useFakeTimers()
  const abort = new AbortController()
  const notify = vi.fn()
  const start = vi.fn().mockRejectedValue(new Error('watch limit'))
  const disconnect = vi.fn()
  vi.stubGlobal(
    'FileSystemObserver',
    class {
      observe = start
      disconnect = disconnect
    }
  )
  const root = {} as FileSystemDirectoryHandle
  new LocalDirectory(root).observe(notify, abort.signal)
  expect(start).toHaveBeenCalledWith(root, { recursive: true })
  await vi.advanceTimersByTimeAsync(5000)
  expect(disconnect).toHaveBeenCalled()
  expect(notify).toHaveBeenCalledOnce()
  abort.abort()
  await vi.advanceTimersByTimeAsync(5000)
  expect(notify).toHaveBeenCalledOnce()
})

it('skips private entries before reading their contents and snapshots immutable bytes', async () => {
  let value = 'before'
  const read = vi.fn(async () => ({
    name: 'code.spx',
    arrayBuffer: async () => new TextEncoder().encode(value).buffer
  }))
  const root = {
    async *values() {
      for (const name of ['.git', '.DS_Store', '.env', '.env.local', 'code.spx'])
        yield { kind: 'file', name, getFile: read }
    }
  } as unknown as FileSystemDirectoryHandle
  const directory = new LocalDirectory(root)
  const files = await directory.read()
  expect(read).toHaveBeenCalledOnce()
  value = 'after'
  expect(await toText(files['code.spx']!)).toBe('before')
  expect(await toText((await directory.read(files))['code.spx']!)).toBe('after')
})

it('selects the editor from portable metadata without scanning project assets', async () => {
  const getFileHandle = vi.fn(async () => ({
    getFile: async () => new File(['{"type":"guided-lesson","owner":"other"}'], 'builder-meta.json')
  }))
  const directory = new LocalDirectory({ getFileHandle } as unknown as FileSystemDirectoryHandle)
  expect(await directory.readMetadata()).toEqual({ type: 'guided-lesson' })
  expect(getFileHandle).toHaveBeenCalledExactlyOnceWith('builder-meta.json')
})
