import { computed, shallowReactive, watch } from 'vue'
import type { Files } from '@/models/common/file'
import type { IProject } from '@/models/project'
import Mutex from '@/utils/mutex'
import { History } from '../common/history'
import type { Directory } from '@/models/common/localdir'
import { readPortableProject, writePortableProject } from '@/models/common/portable-layout'
import type { Disposable } from '@/utils/disposable'
import { reconcile, type Resolution, type Versions } from './reconcile'

type ProjectModel = new () => IProject & Disposable

async function loadProject(project: IProject, files: Files, name: string) {
  const data = await readPortableProject(files)
  data.metadata.displayName ??= name
  await project.load(data)
}

// History captures synchronously while already holding the project lock.
function snapshotFiles(project: IProject) {
  return writePortableProject({ ...project.metadata, type: project.type }, project.exportFiles())
}

type LoadedProject = {
  Model: ProjectModel
  base: Versions
  project: IProject
  capture: () => Files
  history: History
  signal: AbortSignal
  busy: boolean
}

export class DirectorySession {
  readonly status = shallowReactive({
    pending: false,
    applying: false,
    error: '',
    conflicts: [] as string[],
    synced: 0
  })
  private queue = new Mutex()
  private conflict: Versions | null = null
  private notice: ReturnType<typeof setTimeout> | null = null
  private loaded: LoadedProject | null = null

  constructor(
    readonly name: string,
    private directory: Directory
  ) {}

  async start(project: IProject, Model: ProjectModel, signal: AbortSignal) {
    const disk = await this.directory.read()
    signal.throwIfAborted()
    await loadProject(project, disk, this.name)
    signal.throwIfAborted()
    const files = computed(() => snapshotFiles(project))
    const capture = () => files.value
    let timer: ReturnType<typeof setTimeout> | null = null
    const schedule = () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        if (loaded.busy) return
        timer = null
        void this.sync().catch(() => {})
      }, 400)
    }
    const edited = () => {
      this.status.pending = true
      schedule()
    }
    const history = new History({
      mutex: project.mutex,
      exportFiles: capture,
      loadFiles: (files) => this.apply(project, files)
    })
    const loaded = { Model, base: { disk, editor: capture() }, project, capture, history, signal, busy: false }
    this.loaded = loaded
    const stop = watch(files, edited)
    this.directory.observe(schedule, signal)
    window.addEventListener('focus', schedule, { signal })
    window.addEventListener('pageshow', schedule, { signal })
    document.addEventListener(
      'visibilitychange',
      () => {
        if (!document.hidden) schedule()
      },
      { signal }
    )

    watchInteraction(signal, (busy) => {
      loaded.busy = busy
      if (!busy && timer) schedule()
    })
    signal.addEventListener('abort', () => {
      stop()
      if (timer) clearTimeout(timer)
      if (this.loaded === loaded) {
        this.loaded = null
        if (this.notice) clearTimeout(this.notice)
        this.status.synced = 0
      }
    })
    // Cover edits made between the initial read and observer registration.
    schedule()
    return history
  }

  async retry(choice?: Resolution['choice']) {
    try {
      await this.directory.requestWrite()
      await this.sync(choice)
    } catch (error) {
      this.status.error = String(error)
    }
  }

  async sync(choice?: Resolution['choice']) {
    const loaded = this.loaded
    if (!loaded) return
    const { signal } = loaded
    const resolution = choice && this.conflict ? { ...this.conflict, choice } : undefined
    return this.queue.runExclusive(async () => {
      try {
        do {
          signal.throwIfAborted()
          if (loaded.busy) throw new Error('Finish the current edit first')
        } while (!(await this.step(loaded, resolution)))
        this.status.pending = false
        this.status.error = ''
      } catch (error) {
        if (!signal.aborted) this.status.error = error instanceof Error ? error.message : String(error)
        throw error
      }
    })
  }

  private async step(loaded: LoadedProject, resolution?: Resolution) {
    const { project, capture, signal, base } = loaded
    let snapshot = capture()
    const { metadata, files } = await project.export(signal, { updateThumbnail: false, ensureAIDescription: false })
    const editor = writePortableProject(metadata, files)
    const disk = await this.directory.read(base.disk)
    const { merged, writes, conflicts, external } = await reconcile(base, editor, disk, resolution)
    signal.throwIfAborted()
    if (capture() !== snapshot) return false
    this.status.conflicts = conflicts
    this.conflict = conflicts.length ? { editor, disk } : null
    if (conflicts.length) throw new Error('Conflicting changes')
    if (!external.length && !writes.length) {
      loaded.base = { disk, editor }
      return true
    }

    // Try the merge in isolation before changing the active project or writing to disk.
    const trial = new loaded.Model()
    let affected: string[]
    try {
      await loadProject(trial, merged, this.name)
      const validated = snapshotFiles(trial)
      affected = external.filter((path) => editor[path] || validated[path])
    } finally {
      trial.dispose()
    }
    const targets = [...writes, ...affected]
    // Detect a stale batch before applying external changes or writing its first file.
    for (const path of targets) await this.directory.check(path, disk[path])
    signal.throwIfAborted()
    if (capture() !== snapshot) return false
    if (affected.length) {
      const updated = await this.acceptExternal(loaded, merged, affected.length, () => capture() === snapshot)
      if (!updated) return false
      snapshot = updated
    }
    await this.save(loaded, disk, merged, writes, snapshot)
    return capture() === snapshot
  }

  private async apply(project: IProject, raw: Files) {
    this.status.applying = true
    try {
      await loadProject(project, raw, this.name)
    } finally {
      this.status.applying = false
    }
  }

  private async acceptExternal(loaded: LoadedProject, merged: Files, count: number, current: () => boolean) {
    const stale = new Error('Changed during sync')
    try {
      const snapshot = await loaded.history.doAction(
        { name: { en: 'Sync external changes', zh: '同步外部修改' } },
        async () => {
          await this.apply(loaded.project, merged)
          return loaded.capture()
        },
        () => {
          loaded.signal.throwIfAborted()
          if (loaded.busy || !current()) throw stale
        }
      )
      this.status.synced = count
      if (this.notice) clearTimeout(this.notice)
      this.notice = setTimeout(() => (this.status.synced = 0), 3000)
      return snapshot
    } catch (error) {
      if (error === stale) return null
      throw error
    }
  }

  private async save(loaded: LoadedProject, disk: Files, merged: Files, writes: string[], snapshot: Files) {
    // Advance the baseline one successful write at a time so retries can reconcile a partial save.
    const editor = { ...snapshot }
    for (const path of writes) editor[path] = loaded.base.editor[path]
    loaded.base = { disk, editor }
    // A later target can change while earlier files are being written.
    for (const path of writes) {
      await this.directory.check(path, disk[path])
      loaded.signal.throwIfAborted()
      await this.directory.write(path, merged[path])
      editor[path] = snapshot[path]
      if (merged[path]) disk[path] = merged[path]
      else delete disk[path]
    }
  }
}

function watchInteraction(signal: AbortSignal, update: (busy: boolean) => void) {
  let composing = false
  let dragging = false
  function changed(event: Event) {
    if (event.type.startsWith('composition')) composing = event.type === 'compositionstart'
    else dragging = event.type === 'pointerdown'
    update(composing || dragging)
  }
  for (const type of ['compositionstart', 'compositionend', 'pointerdown', 'pointerup', 'pointercancel', 'blur']) {
    window.addEventListener(type, changed, { signal, capture: type.startsWith('pointer') })
  }
}
