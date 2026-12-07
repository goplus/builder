/**
 * @desc Zip-related utilities based on fflate
 */

import { unzip as fflateUnzip, zip as fflateZip } from 'fflate'
import type * as fflate from 'fflate'

export type Zippable = fflate.AsyncZippable
export type ZipOptions = fflate.AsyncZipOptions & {
  signal?: AbortSignal
}

export function zip(zippable: Zippable, { signal, ...options }: ZipOptions = {}) {
  return new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
    const stopZipping = fflateZip(zippable, options ?? {}, (err, data) => {
      if (err) reject(err)
      // https://www.typescriptlang.org/docs/handbook/release-notes/typescript-5-7.html#support-for---target-es2024-and---lib-es2024
      else resolve(data as Uint8Array<ArrayBuffer>)
    })
    signal?.addEventListener(
      'abort',
      () => {
        stopZipping()
        reject(signal.reason)
      },
      { once: true }
    )
  })
}

export type Unzipped = {
  [path: string]: Uint8Array<ArrayBuffer>
}
export type UnzipOptions = fflate.AsyncUnzipOptions & {
  signal?: AbortSignal
}

const utf8Decoder = new TextDecoder('utf-8')

export function unzip(data: Uint8Array, { signal, ...options }: UnzipOptions = {}) {
  return new Promise<Unzipped>((resolve, reject) => {
    const stopUnzipping = fflateUnzip(
      data,
      {
        // Tools like macOS Archive Utility can write UTF-8 names without setting ZIP's UTF-8 flag.
        filenameDecoder: (bytes) => utf8Decoder.decode(bytes),
        ...options
      },
      (err, unzipped) => {
        if (err) reject(err)
        // https://www.typescriptlang.org/docs/handbook/release-notes/typescript-5-7.html#support-for---target-es2024-and---lib-es2024
        else resolve(unzipped as Unzipped)
      }
    )
    signal?.addEventListener(
      'abort',
      () => {
        stopUnzipping()
        reject(signal.reason)
      },
      { once: true }
    )
  })
}
