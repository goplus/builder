import { computed, markRaw, shallowReactive, shallowRef, triggerRef, toValue, type MaybeRefOrGetter } from 'vue'
import { extname, stripExt } from '@/utils/path'
import type { File, Files } from './file'

type Source = MaybeRefOrGetter<File | undefined>

function absolute(base: string, path: string) {
  if (path.startsWith('/') || /[\\\0]/.test(path)) throw new Error('Invalid path: ' + path)
  const parts = base ? base.split('/') : []
  for (const part of path.split('/')) {
    if (!part || part === '.') continue
    if (part !== '..') parts.push(part)
    else if (parts.length) parts.pop()
    else throw new Error('Path escapes project: ' + path)
  }
  return parts.join('/')
}

function relative(base: string, path: string) {
  const a = base ? base.split('/') : []
  const b = path.split('/')
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  return [...a.slice(i).map(() => '..'), ...b.slice(i)].join('/')
}

class FileRecord {
  // A filtered snapshot also depends on ownership changes with no change to the file.
  readonly refs = shallowReactive(new Set<FileEntry>())
  readonly source = shallowRef<Source>()
  readonly content = computed(() => toValue<File | undefined>(this.source.value))
  constructor(
    readonly key: string,
    source?: Source
  ) {
    this.source.value = source
  }
}

// Records with no initial consumer survive until a model actually takes ownership.
class Space {
  readonly records = new Map<string, FileRecord>()
  readonly #revision = shallowRef(0)
  get version() {
    return this.#revision.value
  }
  private directories = new Map<string, number>()

  private parents(key: string) {
    const paths = []
    for (let i = key.indexOf('/'); i >= 0; i = key.indexOf('/', i + 1)) paths.push(key.slice(0, i))
    return paths
  }

  available(key: string, ignored: Set<FileRecord>, planned: Set<string>) {
    if (!key) throw new Error('Empty filename')
    for (const parent of this.parents(key)) {
      const record = this.records.get(parent)
      if ((record && !ignored.has(record)) || planned.has(parent)) throw new Error('File blocks directory: ' + parent)
    }
    const existing = this.records.get(key)
    return (!existing || ignored.has(existing)) && !this.directories.has(key) && !planned.has(key)
  }

  allocate(key: string, fixed: boolean, ignored = new Set<FileRecord>(), planned = new Set<string>()) {
    let next = key
    for (let i = 2; !this.available(next, ignored, planned); i++) {
      if (fixed) throw new Error('Conflicting files at ' + key)
      next = stripExt(key) + '-' + i + extname(key)
    }
    return next
  }

  // Mutations must not subscribe a Vue caller (e.g. an asset preview) to its own writes.
  insert(record: FileRecord) {
    if (this.records.has(record.key)) throw new Error('Conflicting files at ' + record.key)
    this.records.set(record.key, record)
    for (const p of this.parents(record.key)) this.directories.set(p, (this.directories.get(p) ?? 0) + 1)
    triggerRef(this.#revision)
  }

  remove(record: FileRecord) {
    if (this.records.get(record.key) !== record) return
    this.records.delete(record.key)
    for (const p of this.parents(record.key)) {
      const n = this.directories.get(p)!
      if (n === 1) this.directories.delete(p)
      else this.directories.set(p, n - 1)
    }
    triggerRef(this.#revision)
  }
}

// Only this module can access the underlying space and register ownership.
const state = Symbol('directory')
const claims = Symbol('references')
const parentScope = Symbol('parent')
const clear = Symbol('clear')
type Directory = { space: Space; base: string; owner: FSScope | null }

/** Directory view. Looking up a file never establishes ownership. */
export interface IFS {
  readonly [state]: Directory
  cd(path: string): IFS
  get(path: string): File | undefined
  toFiles(): Files
}

export class FS implements IFS {
  private readonly directory: Directory
  get [state](): Directory {
    const { owner, base } = this.directory
    // A retained child directory follows the scope even after it changes file systems.
    if (owner && owner.directory !== this.directory) {
      const parent = owner[state]
      return { space: parent.space, base: absolute(parent.base, base), owner }
    }
    return this.directory
  }

  constructor(space = new Space(), base = '', owner: FSScope | null = null) {
    this.directory = { space, base: owner ? relative(owner[state].base, base) : base, owner }
    markRaw(this)
  }

  /** Import immutable file versions without claiming them on behalf of a model. */
  static fromFiles(files: Files) {
    const fs = new FS()
    fs.seed(files)
    return fs
  }

  /** Check exclusive ownership before changing any of a project's files. */
  private static unclaimed(root: FSScope) {
    const files = new Map<FileRecord, string>()
    const { space, base } = root[state]
    const prefix = base ? base + '/' : ''
    for (const [key, record] of space.records) {
      if (!key.startsWith(prefix)) continue
      if (!record.refs.size) files.set(record, key.slice(prefix.length))
      for (const entry of record.refs) {
        let owner: FSScope | null = entry.scope
        while (owner && owner !== root) owner = owner[parentScope]
        if (!owner) throw new Error('Directory in use: ' + key)
      }
    }
    return files
  }

  /** Replace a project after parsing it in a separate space. Keep the root scope's identity. */
  static replace(root: FSScope, input: Files | FSScope) {
    const next = input instanceof FSScope ? input : new FSScope(FS.fromFiles(input))
    if (root[state].space === next[state].space) throw new Error('Expected a separate file space')
    const previous = FS.unclaimed(root)
    const supporting = FS.unclaimed(next)
    root[clear]()
    for (const record of previous.keys()) root[state].space.remove(record)
    const source = next[state].space
    next.moveTo(root)
    FS.transferSupportingFiles(source, root, supporting)
  }

  /** Unlike moving an individual asset, moving an embedded game includes its unclaimed files. */
  static moveRoot(root: FSScope, destination: IFS) {
    const previous = root[state]
    const target = destination[state]
    if (
      previous.space === target.space &&
      (!previous.base ||
        !target.base ||
        (target.base + '/').startsWith(previous.base + '/') ||
        (previous.base + '/').startsWith(target.base + '/'))
    ) {
      throw new Error('Overlapping project directories')
    }
    if (!target.space.available(target.base, new Set(), new Set())) throw new Error('Game destination is not empty')
    const supporting = FS.unclaimed(root)
    const source = previous.space
    root.moveTo(destination)
    FS.transferSupportingFiles(source, root, supporting)
  }

  private static transferSupportingFiles(source: Space, root: FSScope, files: Map<FileRecord, string>) {
    const { space, base } = root[state]
    for (const [record, path] of files) {
      source.remove(record)
      space.insert(new FileRecord(absolute(base, path), record.source.value))
    }
  }

  private seed(files: Files) {
    for (const [path, file] of Object.entries(files)) {
      if (file == null) continue
      const key = absolute(this[state].base, path)
      if (relative(this[state].base, key) !== path || path.startsWith('../'))
        throw new Error('Invalid file path: ' + path)
      this[state].space.insert(new FileRecord(this[state].space.allocate(key, true), file))
    }
  }

  cd(path: string): IFS {
    const { space, base, owner } = this[state]
    return new FS(space, absolute(base, path), owner)
  }

  get(path: string) {
    void this[state].space.version
    return this[state].space.records.get(absolute(this[state].base, path))?.content.value
  }

  /** Resolve all sources now. The returned files never read future model state. */
  toFiles(exclude?: (owner: FSScope) => boolean): Files {
    void this[state].space.version
    const files: [string, File][] = []
    const prefix = this[state].base ? this[state].base + '/' : ''
    for (const [path, record] of this[state].space.records) {
      if (!path.startsWith(prefix)) continue
      // Unclaimed files belong to the project. A shared file survives if any consumer needs it.
      if (exclude && record.refs.size && [...record.refs].every((entry) => exclude(entry.scope))) continue
      const file = record.content.value
      if (file != null) files.push([path.slice(prefix.length), file])
    }
    return Object.fromEntries(files)
  }
}

/** One business reference. Updating shared content detaches only this reference. */
export class FileEntry {
  private fixed = false
  #current = shallowRef<FileRecord>()
  private released = false

  constructor(
    readonly scope: FSScope,
    record: FileRecord
  ) {
    markRaw(this)
    scope[claims].add(this)
    this.bind(record)
  }

  get path() {
    const record = this.#current.value
    this.check()
    return relative(this.scope[state].base, record!.key)
  }

  fixPath() {
    this.fixed = true
    return this
  }

  get file() {
    this.check()
    return this.#current.value?.content.value
  }

  setSource(source: Source) {
    this.check()
    const record = this.#current.value!
    if (record.refs.size > 1) {
      const key = this.scope[state].space.allocate(record.key, this.fixed)
      this.attach(key, source)
    } else record.source.value = source
    return this
  }

  /** Change a path explicitly. On failure the old binding remains intact. */
  moveTo(path: string, unique = false) {
    this.check()
    const key = absolute(this.scope[state].base, path)
    const record = this.#current.value!
    if (key !== record.key)
      this.attach(this.scope[state].space.allocate(key, this.fixed || !unique), record.source.value)
    return this
  }

  release() {
    if (this.released) return
    this.released = true
    this.scope[claims].delete(this)
    this.unbind()
  }

  private check() {
    if (this.released) throw new Error('Released file reference')
  }

  private attach(key: string, source?: Source) {
    const next = new FileRecord(key, source)
    this.scope[state].space.insert(next)
    this.unbind()
    this.bind(next)
  }

  private bind(record: FileRecord) {
    record.refs.add(this)
    this.#current.value = record
  }

  private unbind() {
    const record = this.#current.value
    if (!record) return
    record.refs.delete(this)
    if (!record.refs.size) this.scope[state].space.remove(record)
    // Synchronous observers of a moving reference must never see an unbound intermediate state.
    if (this.released) this.#current.value = undefined
  }

  /** @internal Share a record only when explicitly requested, never by File equality. */
  share(scope: FSScope) {
    this.check()
    const record = this.#current.value
    if (!record || scope[state].space !== this.scope[state].space)
      throw new Error('Cannot share an unbound or foreign file')
    return new FileEntry(scope, record)
  }

  // Plan the whole move before touching a record. The map is local to this operation.
  static relocate(dirs: Map<FSScope, IFS>, paths: Map<FileEntry, string>) {
    const groups = new Map<FileRecord, FileEntry[]>()
    const ignored = new Set<FileRecord>()
    const planned = new Set<string>()
    for (const [scope, dir] of dirs) {
      for (const entry of scope[claims]) {
        const record = entry.#current.value
        absolute(dir[state].base, paths.get(entry) ?? entry.path)
        if (!record) continue
        const entries = groups.get(record) ?? []
        entries.push(entry)
        groups.set(record, entries)
      }
    }
    for (const [record, entries] of groups) {
      if (record.refs.size !== entries.length) continue
      const first = entries.find((e) => e.fixed) ?? entries[0]
      const target = dirs.get(first.scope)!
      const key = absolute(target[state].base, paths.get(first) ?? first.path)
      if (target[state].space !== first.scope[state].space || key !== record.key) ignored.add(record)
    }
    const moves = new Map<FileRecord, FileRecord>()
    const fixed = (entries: FileEntry[]) => entries.some((e) => e.fixed)
    for (const [record, entries] of [...groups].sort((a, b) => Number(fixed(b[1])) - Number(fixed(a[1])))) {
      const entry = entries.find((e) => e.fixed) ?? entries[0]
      const dir = dirs.get(entry.scope)!
      const wanted = absolute(dir[state].base, paths.get(entry) ?? entry.path)
      if (dir[state].space === entry.scope[state].space && wanted === record.key) {
        planned.add(wanted)
        continue
      }
      const key = dir[state].space.allocate(wanted, fixed(entries), ignored, planned)
      planned.add(key)
      moves.set(record, new FileRecord(key, record.source.value))
    }
    for (const [record, entries] of groups) if (moves.has(record)) for (const entry of entries) entry.unbind()
    for (const [scope, dir] of dirs) {
      scope[state].space = dir[state].space
      scope[state].base = dir[state].base
    }
    for (const [previous, next] of moves) {
      const entries = groups.get(previous)!
      entries[0].scope[state].space.insert(next)
      for (const entry of entries) entry.bind(next)
    }
  }
}

/** A model owns references through this scope, independently of its working directory. */
export class FSScope extends FS {
  readonly [claims] = new Set<FileEntry>()

  get hasEntries() {
    return this[claims].size !== 0
  }
  [parentScope]: FSScope | null
  private children = new Set<FSScope>()
  constructor(directory: IFS) {
    super(directory[state].space, directory[state].base)
    this[state].owner = this
    this[parentScope] = directory[state].owner
    this[parentScope]?.children.add(this)
  }

  /** Claim an input file or reserve an absent path. */
  open(path: string) {
    const key = absolute(this[state].base, path)
    const existing = this[state].space.records.get(key)
    if (existing && existing.content.value === undefined) throw new Error('Reserved path: ' + key)
    return existing ? new FileEntry(this, existing) : this.create(path)
  }

  /** Allocate exactly this path or fail. */
  create(path: string) {
    return this.reserve(path, true)
  }

  /** Claim a free media path without taking over an unrelated file. */
  createUnique(path: string) {
    return this.reserve(path, false)
  }

  acquire(entry: FileEntry) {
    return entry.share(this)
  }

  private reserve(path: string, exact: boolean) {
    const key = this[state].space.allocate(absolute(this[state].base, path), exact)
    const record = new FileRecord(key)
    this[state].space.insert(record)
    return new FileEntry(this, record)
  }

  /** Change a directory name without changing the owner of the scope. */
  rename(name: string, paths?: Map<FileEntry, string>) {
    if (!name || name === '.' || name === '..' || name.includes('/')) throw new Error('Invalid directory: ' + name)
    this.moveTo(new FS(this[state].space, absolute(this[state].base, '../' + name), this[parentScope]), paths)
  }

  moveTo(directory: IFS, paths = new Map<FileEntry, string>()) {
    if (
      this[parentScope] === directory[state].owner &&
      this[state].space === directory[state].space &&
      this[state].base === directory[state].base &&
      !paths.size
    )
      return
    const dirs = new Map<FSScope, IFS>()
    const visit = (scope: FSScope, target: IFS) => {
      dirs.set(scope, target)
      for (const child of scope.children) visit(child, target.cd(relative(scope[state].base, child[state].base)))
    }
    visit(this, directory)
    if (directory[state].owner && dirs.has(directory[state].owner)) throw new Error('Cyclic file scope')
    FileEntry.relocate(dirs, paths)
    this[parentScope]?.children.delete(this)
    this[parentScope] = directory[state].owner
    this[parentScope]?.children.add(this)
  }

  /** Detaching an individual asset does not claim adjacent files. */
  detach() {
    this.moveTo(new FS().cd(this[state].base))
  }

  [clear]() {
    for (const child of this.children) child.dispose()
    for (const entry of this[claims]) entry.release()
  }

  dispose() {
    this[clear]()
    this[parentScope]?.children.delete(this)
    this[parentScope] = null
  }
}

/** Configuration and scripts can reserve their exact path before they have content. */
export function fixedFile(scope: FSScope, path: string, source: Source, loading: boolean) {
  const entry = loading ? scope.open(path) : scope.create(path)
  return entry.fixPath().setSource(source)
}

/** Media loaded from a config takes a reference. New media always allocates its own file. */
export function mediaFile(scope: FSScope, file: File, preferred: string, original?: string | FileEntry) {
  if (original instanceof FileEntry) return scope.acquire(original)
  if (original != null) {
    if (scope.get(original) !== file) throw new Error('Missing or stale file: ' + original)
    return scope.open(original)
  }
  return scope.createUnique(preferred).setSource(file)
}

/** Preserve the name while the format is compatible. */
export function replaceMedia(entry: FileEntry, file: File) {
  if (extname(entry.path).toLowerCase() !== extname(file.name).toLowerCase()) {
    entry.moveTo(stripExt(entry.path) + extname(file.name), true)
  }
  entry.setSource(file)
}
