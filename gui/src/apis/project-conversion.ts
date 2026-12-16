import * as sb2xbp from '@xgo-pkgs/sb2xbp'
import { capture, DefaultException } from '@/utils/exception'
import { humanizeFileSize } from '@/utils/utils'
import { client } from './common'

// Match the archive limit enforced by sb2xbp's WASM reader (scratch.MaxExpanded).
const maxArchiveSize = 1024 ** 3

export function convertWithManifest(form: FormData, signal?: AbortSignal) {
  return client.postBinary('/project-conversions/with-manifest', form, { signal, timeout: 60_000 })
}

export function prefetchScratchConverter() {
  return sb2xbp.preload().catch(capture)
}

export async function convertScratchProject(file: File, signal?: AbortSignal) {
  signal?.throwIfAborted()
  if (file.size > maxArchiveSize) {
    const limit = humanizeFileSize(maxArchiveSize)
    throw new DefaultException({
      en: `file size exceeds the ${limit.en} limit`,
      zh: `文件大小超过 ${limit.zh} 上限`
    })
  }
  return sb2xbp.convert(file, signal)
}
