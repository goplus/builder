import { capture, DefaultException } from '@/utils/exception'

const scope = '/spx-runtime-preview/'
// XBuilder constructs these URLs. The runner resolves its other files.
const requiredFiles = ['runner.html', 'engine.wasm', 'engine.zip', 'ispx.wasm']
const contentTypes: Record<string, string> = {
  html: 'text/html',
  js: 'text/javascript',
  wasm: 'application/wasm',
  zip: 'application/zip'
}

export type LocalSpxRuntime = {
  baseUrl: string
  /** Retain the cached files for one preview and return its release function. */
  retain(): () => Promise<void>
  /** Release the reference acquired when the runtime was loaded. */
  dispose(): Promise<void>
}

async function activateServiceWorker() {
  const registration = await navigator.serviceWorker.register(scope + 'sw.js')
  const worker = registration.active ?? registration.installing ?? registration.waiting
  if (worker?.state === 'activated') return
  if (worker == null) throw new Error('Local runtime service worker is unavailable')

  // The editor is outside the worker's scope, so navigator.serviceWorker.ready does not wait for this registration.
  await new Promise<void>((resolve, reject) => {
    function handleStateChange() {
      if (worker?.state === 'activated') {
        worker.removeEventListener('statechange', handleStateChange)
        resolve()
      } else if (worker?.state === 'redundant') {
        worker.removeEventListener('statechange', handleStateChange)
        reject(new Error('Local runtime service worker failed to activate'))
      }
    }
    worker.addEventListener('statechange', handleStateChange)
    handleStateChange()
  })
}

export async function loadLocalSpxRuntime(files: File[]): Promise<LocalSpxRuntime> {
  const entries = new Map(
    files.map((file) => {
      const path = file.webkitRelativePath?.split('/').slice(1).join('/')
      if (path == null || path === '') {
        throw new DefaultException({
          en: 'could not read file paths in the selected folder',
          zh: '无法读取所选文件夹中的文件路径'
        })
      }
      return [path, file]
    })
  )
  const missing = requiredFiles.filter((path) => !entries.has(path))
  if (missing.length > 0) {
    throw new DefaultException({
      en: `The selected runtime folder is missing ${missing.join(', ')}`,
      zh: `所选的运行时文件夹缺少 ${missing.join(', ')}`
    })
  }

  await activateServiceWorker()
  const id = crypto.randomUUID()
  // The service worker uses the ID from each request URL to find its cache.
  const baseUrl = scope + id
  const cacheName = 'builder-spx-runtime-' + id
  const openingCache = caches.open(cacheName)

  async function removeCache() {
    window.removeEventListener('pagehide', handlePageHide)
    await openingCache
      .then(
        () => caches.delete(cacheName),
        () => undefined
      )
      .catch((error) => capture(error, 'Failed to remove local runtime files'))
  }

  let references = 0

  function retain() {
    references++
    let released = false
    return async () => {
      if (released) return
      released = true
      references--
      if (references === 0) await removeCache()
    }
  }

  const dispose = retain()

  function handlePageHide(event: PageTransitionEvent) {
    if (!event.persisted) void removeCache()
  }

  window.addEventListener('pagehide', handlePageHide)
  try {
    const cache = await openingCache
    for (const [path, file] of entries) {
      const extension = path.slice(path.lastIndexOf('.') + 1).toLowerCase()
      const url = baseUrl + '/' + path.split('/').map(encodeURIComponent).join('/')
      await cache.put(
        url,
        new Response(file, {
          headers: {
            'Content-Type': contentTypes[extension] ?? (file.type || 'application/octet-stream'),
            'Cross-Origin-Embedder-Policy': 'require-corp',
            'Cross-Origin-Opener-Policy': 'same-origin'
          }
        })
      )
    }
  } catch (error) {
    await dispose()
    throw error
  }

  return { baseUrl, retain, dispose }
}
