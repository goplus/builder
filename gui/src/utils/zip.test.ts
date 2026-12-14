// @vitest-environment node

import { Worker } from 'node:worker_threads'
import { zipSync } from 'fflate'
import { describe, expect, it, vi } from 'vitest'

import { unzip } from './zip'

describe('unzip', () => {
  it('decodes UTF-8 filenames when the ZIP UTF-8 flag is unset', async () => {
    const name = '课程.txt'
    const contents = new Uint8Array([1, 2, 3])
    const archive = zipSync({ [name]: contents })
    const headers = new DataView(archive.buffer, archive.byteOffset, archive.byteLength)

    // zipSync writes a 22-byte end record with no comment. Read the central directory offset from it.
    const centralDirectory = headers.getUint32(archive.byteLength - 22 + 16, true)
    const utf8Flag = 1 << 11
    for (const flagsOffset of [6, centralDirectory + 8]) {
      headers.setUint16(flagsOffset, headers.getUint16(flagsOffset, true) & ~utf8Flag, true)
    }

    expect(await unzip(archive)).toEqual({ [name]: contents })
  })

  it('sends each async unzip worker a buffer containing only its compressed entry', async () => {
    // Large, highly compressible entries trigger fflate's worker path.
    const contents = new Uint8Array(640 * 1024).fill(65)
    const archive = zipSync({ 'first.txt': contents, 'second.txt': contents })
    const originalArchive = archive.slice()
    const originalPostMessage = Worker.prototype.postMessage
    const payloads: { entrySize: number; bufferSize: number }[] = []
    const postMessage = vi.spyOn(Worker.prototype, 'postMessage').mockImplementation(function (
      this: Worker,
      message,
      transferList
    ) {
      // Record sizes before postMessage can detach transferred buffers.
      if (Array.isArray(message) && message[0] instanceof Uint8Array) {
        payloads.push({ entrySize: message[0].byteLength, bufferSize: message[0].buffer.byteLength })
      }
      originalPostMessage.call(this, message, transferList)
    })

    try {
      const files = await unzip(archive)
      expect(payloads).toHaveLength(2)
      for (const { entrySize, bufferSize } of payloads) {
        expect(bufferSize).toBe(entrySize)
        expect(bufferSize).toBeLessThan(originalArchive.byteLength)
      }
      expect(archive).toEqual(originalArchive)
      expect(Object.keys(files).sort()).toEqual(['first.txt', 'second.txt'])
      expect(Buffer.compare(files['first.txt']!, contents)).toBe(0)
      expect(Buffer.compare(files['second.txt']!, contents)).toBe(0)
    } finally {
      postMessage.mockRestore()
    }
  })
})
