// @vitest-environment node

import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { gunzipSync } from 'node:zlib'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

// The Go worker reads ranges with FileReaderSync. Model that browser-only
// API here so the built WASM can run against actual ZIPs in CI.
function file(bytes: Uint8Array) {
  return {
    size: bytes.length,
    slice(start: number, end: number) {
      const chunk = bytes.slice(start, end)
      return { size: chunk.length, bytes: chunk }
    }
  }
}

async function readPart(part: Blob) {
  const buffer = await part.arrayBuffer()
  return part.type === 'application/gzip'
    ? gunzipSync(new Uint8Array(buffer)).toString()
    : strFromU8(new Uint8Array(buffer))
}

const post = vi.fn()
const module = await WebAssembly.compile(new Uint8Array(await readFile('src/assets/wasm/sb2xbp.wasm')))
const scope = globalThis as unknown as {
  onmessage: (event: {
    data: ReturnType<typeof file> | { file: ReturnType<typeof file>; module: WebAssembly.Module }
  }) => Promise<void>
}

function start(input: ReturnType<typeof file>) {
  return scope.onmessage({ data: { file: input, module } })
}

beforeEach(async () => {
  vi.resetModules()
  vi.stubGlobal('self', globalThis)
  vi.stubGlobal('scratchFile', null)
  vi.stubGlobal('inflateScratch', null)
  vi.stubGlobal('onmessage', null)
  vi.stubGlobal('postMessage', post.mockReset())
  vi.stubGlobal(
    'FileReaderSync',
    class {
      readAsArrayBuffer(chunk: { bytes: Uint8Array }) {
        return chunk.bytes.buffer
      }
    }
  )
  await import('./project-conversion.worker')
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('runs the built WASM and replaces the map with local media', async () => {
  const project = JSON.stringify({
    targets: [{ isStage: true, costumes: [{ md5ext: 'day.svg' }] }],
    notes: 'test'.repeat(400)
  })
  const data = file(
    zipSync({
      'project.json': strToU8(project),
      'day.svg': strToU8('<svg viewBox="-3 2 10 10"><path stroke-width="none"/></svg>')
    })
  )
  const pending = start(data)
  await vi.waitFor(() => expect(post).toHaveBeenCalledOnce())
  const first = post.mock.calls[0][0]
  expect(first.type).toBe('compile')
  expect(first.project.type).toBe('application/gzip')
  expect(await readPart(first.project)).toBe(project)
  expect(JSON.parse(await readPart(first.manifest))).toEqual({
    assets: { 'day.svg': { format: 'svg', viewBoxOffsetX: -3, viewBoxOffsetY: 2 } }
  })
  const partial = file(
    zipSync({
      'main.spx': strToU8('onStart {}'),
      'assets/index.json': strToU8('{}'),
      'asset-manifest.json': strToU8('{"assets":{"assets/sky.svg":"day.svg"}}')
    })
  )
  scope.onmessage({ data: partial })
  await pending
  const last = post.mock.calls[1][0]
  expect(last.type).toBe('done')
  const result = unzipSync(new Uint8Array(await last.xbp.arrayBuffer()))
  expect(Object.keys(result).sort()).toEqual(['assets/index.json', 'assets/sky.svg', 'main.spx'])
  expect(strFromU8(result['assets/sky.svg'])).toBe('<svg viewBox="-3 2 10 10"><path/></svg>')
})

it('reports invalid input without requesting server conversion', async () => {
  await start(file(strToU8('not a ZIP')))
  expect(post).toHaveBeenCalledExactlyOnceWith({ type: 'error', message: expect.stringContaining('zip') })
})

it('checks the CRC of an accelerated SVG before requesting conversion', async () => {
  const svg = '<svg><image href="data:image/png;base64,' + randomBytes(32768).toString('base64') + '"/></svg>'
  const zip = zipSync({
    'project.json': strToU8(JSON.stringify({ targets: [{ costumes: [{ md5ext: 'big.svg' }] }] })),
    'big.svg': strToU8(svg)
  })
  // Corrupt only the CRC in the SVG's central directory record.
  const record = Buffer.from(zip).lastIndexOf('PK\x01\x02')
  expect(record).toBeGreaterThan(0)
  zip[record + 16] ^= 1
  const pending = start(file(zip))
  const inflate = vi.spyOn(globalThis as unknown as { inflateScratch: () => Uint8Array }, 'inflateScratch')
  await pending
  expect(inflate).toHaveBeenCalledOnce()
  expect(post).toHaveBeenCalledExactlyOnceWith({ type: 'error', message: expect.stringContaining('checksum') })
})

it('reports a runtime exit even if the Go runner resolves normally', async () => {
  vi.stubGlobal(
    'Go',
    class {
      exit!: (code: number) => void
      run() {
        this.exit(2)
      }
    }
  )
  vi.spyOn(WebAssembly, 'instantiate').mockResolvedValue({} as WebAssembly.Instance)
  await start(file(new Uint8Array()))
  expect(post).toHaveBeenCalledExactlyOnceWith({ type: 'error', message: 'Scratch converter exited with code 2' })
})

it.each([new Error('unavailable'), 'unavailable'])(
  'forwards instantiation failures to the editor (%s)',
  async (error) => {
    vi.spyOn(WebAssembly, 'instantiate').mockRejectedValueOnce(error)
    await start(file(new Uint8Array()))
    expect(post).toHaveBeenCalledExactlyOnceWith({ type: 'error', message: 'unavailable' })
  }
)
