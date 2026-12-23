import { File, type Files } from './file'
import { metadataFileName, readPortableMetadata } from './portable-layout'

function excluded(name: string) {
  return /^(?:\.git|\.env(?:\..*)?|\.DS_Store)$/i.test(name)
}

export function checkPath(path: string) {
  if (path.split('/').some((part) => !part || part === '.' || part === '..' || part.includes('\\') || excluded(part)))
    throw new Error(`Invalid project path: ${path}`)
}

export async function same(a?: File, b?: File) {
  if (a === b) return true
  if (!a || !b) return false
  const x = new Uint8Array(await a.arrayBuffer())
  const y = new Uint8Array(await b.arrayBuffer())
  if (x.length !== y.length) return false
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false
  return true
}

export async function changes(before: Files, after: Files) {
  const paths = []
  for (const path of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (!(await same(before[path], after[path]))) paths.push(path)
  }
  return paths
}

/** File operations used by an ongoing directory editing session. */
export interface Directory {
  observe(notify: () => void, signal: AbortSignal): void
  requestWrite(): Promise<void>
  read(previous?: Files): Promise<Files>
  check(path: string, expected?: File): Promise<void>
  write(path: string, file?: File): Promise<void>
}

// A native File can become unreadable after replacement. History needs the old bytes.
async function snapshot(handle: FileSystemFileHandle) {
  const file = await handle.getFile()
  const bytes = await file.arrayBuffer()
  return new File(file.name, async () => bytes, { lastModified: file.lastModified })
}

type IterableDirectory = FileSystemDirectoryHandle & {
  values(): AsyncIterable<FileSystemDirectoryHandle | FileSystemFileHandle>
}

/** Browser access to a project directory selected by the user. */
export class LocalDirectory implements Directory {
  constructor(readonly root: FileSystemDirectoryHandle) {}

  /** Read just the root metadata to select the editor before loading assets. */
  async readMetadata() {
    const file = await snapshot(await this.root.getFileHandle(metadataFileName))
    return readPortableMetadata(file)
  }

  observe(notify: () => void, signal: AbortSignal) {
    observe(this.root, notify, signal)
  }

  async requestWrite() {
    const handle = this.root as FileSystemDirectoryHandle & {
      requestPermission?: (options: { mode: 'readwrite' }) => Promise<PermissionState>
    }
    await handle.requestPermission?.({ mode: 'readwrite' })
  }

  async read(previous: Files = {}) {
    const files: Files = Object.create(null)
    async function visit(dir: FileSystemDirectoryHandle, prefix: string) {
      for await (const entry of (dir as IterableDirectory).values()) {
        if (excluded(entry.name)) continue
        const path = prefix + entry.name
        if (entry.kind === 'directory') await visit(entry, path + '/')
        else {
          const fresh = await snapshot(entry)
          files[path] = (await same(previous[path], fresh)) ? previous[path] : fresh
        }
      }
    }
    await visit(this.root, '')
    return files
  }

  private async parent(path: string, create = false) {
    checkPath(path)
    const parts = path.split('/')
    const name = parts.pop()!
    let dir = this.root
    for (const part of parts) dir = await dir.getDirectoryHandle(part, { create })
    return { dir, name }
  }

  async check(path: string, expected?: File) {
    let file
    try {
      const { dir, name } = await this.parent(path)
      file = await snapshot(await dir.getFileHandle(name))
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'NotFoundError')) throw e
    }
    if (!(await same(file, expected))) throw new Error(`File changed during save: ${path}`)
  }

  async write(path: string, file?: File) {
    const { dir, name } = await this.parent(path, !!file)
    if (!file) return dir.removeEntry(name)
    const bytes = await file.arrayBuffer()
    const handle = await dir.getFileHandle(name, { create: true })
    const stream = await handle.createWritable()
    try {
      await stream.write(bytes)
      await stream.close()
    } catch (error) {
      await stream.abort().catch(() => {})
      throw error
    }
  }
}

type Observer = {
  observe(root: FileSystemDirectoryHandle, options: { recursive: boolean }): Promise<void>
  disconnect(): void
}

function observe(root: FileSystemDirectoryHandle, notify: () => void, signal: AbortSignal) {
  const Observer = (
    window as Window & {
      FileSystemObserver?: new (callback: (records: { type: string }[]) => void) => Observer
    }
  ).FileSystemObserver
  let observer: Observer | undefined
  let timer: number | undefined
  function fallback() {
    observer?.disconnect()
    if (signal.aborted || timer != null) return
    timer = window.setInterval(() => {
      if (!document.hidden) notify()
    }, 5000)
  }
  signal.addEventListener('abort', () => {
    observer?.disconnect()
    window.clearInterval(timer)
  })
  try {
    if (!Observer) fallback()
    else {
      observer = new Observer((records) => {
        if (records.some((r) => r.type === 'errored')) fallback()
        notify()
      })
      observer.observe(root, { recursive: true }).catch(fallback)
    }
  } catch {
    fallback()
  }
}
