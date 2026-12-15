import * as sb2xbp from '@xgo-pkgs/sb2xbp'
import { client } from './common'

sb2xbp.setup({
  convertWithManifest(form, signal) {
    return client.postBinary('/project-conversions/with-manifest', form, { signal, timeout: 60_000 })
  }
})

export function prefetchScratchConverter() {
  return sb2xbp.preload().catch(() => {
    // A later import retries a failed preload.
  })
}

export function convertScratchProject(file: File, signal?: AbortSignal) {
  return sb2xbp.convert(file, signal)
}
