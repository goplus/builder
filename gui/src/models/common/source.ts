import { cloneDeep, isEqual, isPlainObject } from 'lodash'
import { markRaw } from 'vue'
import { extname } from '@/utils/path'
import { type File, fromText, toText, type Files } from './file'

type Fields = Record<string, unknown>

function patch(original: Fields, initial: Fields, current: Fields) {
  const result: Fields = Object.assign(Object.create(null), original)
  for (const key of new Set([...Object.keys(initial), ...Object.keys(current)])) {
    const before = initial[key]
    const after = current[key]
    if (isEqual(before, after)) continue
    if (after === undefined) delete result[key]
    else if (isPlainObject(before) && isPlainObject(after) && isPlainObject(original[key])) {
      result[key] = patch(original[key] as Fields, before as Fields, after as Fields)
    } else {
      result[key] = after
    }
  }
  return result
}

/** Each child supplies its own updated config, so arrays can be replaced without matching by index. */
export class ConfigSource<T extends Fields> {
  readonly original: T
  readonly initial: T

  constructor(original: T, initial: T) {
    this.original = cloneDeep(original)
    this.initial = cloneDeep(initial)
    markRaw(this)
  }

  update(current: T): T {
    return patch(this.original, this.initial, current) as T
  }
}

// Compare decimal values without converting the original digits to a JS number.
function decimal(token: string) {
  const [mantissa, exponent = '0'] = token.toLowerCase().split('e')
  const [whole, fraction = ''] = mantissa.split('.')
  const digits = (whole + fraction).replace(/^-?0*/, '')
  if (!digits) return '0'
  const significant = digits.replace(/0+$/, '')
  return significant + 'e' + (Number(exponent) - fraction.length + digits.length - significant.length)
}

function checkNumbers(text: string, name: string) {
  for (const [token] of text.matchAll(/"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g)) {
    if (token.startsWith('"')) continue
    const value = Number(token)
    if (!Number.isFinite(value) || decimal(token) !== decimal(String(value))) {
      throw new Error('Cannot save ' + name + ' without losing numeric precision')
    }
  }
}

/** The immutable file is also the snapshot used by History. */
export class ConfigFile<T extends Fields> extends ConfigSource<T> {
  constructor(
    private file: File,
    private text: string,
    original: T,
    initial: T
  ) {
    super(original, initial)
  }

  export(current: T, requiredId?: string) {
    if (requiredId == null && isEqual(this.initial, current)) return this.file
    const updated = this.update(current)
    if (requiredId != null) Object.assign(updated, { builder_id: requiredId })
    if (isEqual(updated, this.original)) return this.file
    checkNumbers(this.text, this.file.name)
    const newline = this.text.includes('\r\n') ? '\r\n' : '\n'
    const indent = this.text.match(/\n([ \t]*)"/)?.[1] ?? (this.text.trim().includes('\n') ? '  ' : '')
    let content = JSON.stringify(updated, null, indent).replaceAll('\n', newline)
    if (this.text.endsWith('\n')) content += newline
    return fromText(this.file.name, content)
  }
}

export async function readConfig<T extends Fields>(file: File, signal?: AbortSignal) {
  const text = await toText(file, signal)
  const config: T = JSON.parse(text)
  return { config, bind: (initial: T) => new ConfigFile(file, text, config, initial) }
}

export function writeConfig<T extends Fields>(
  name: string,
  config: T,
  source: ConfigFile<T> | null | undefined,
  requiredId?: string
) {
  return source?.export(config, requiredId) ?? fromText(name, JSON.stringify(config, null, 2) + '\n')
}

export function mediaPath(original: string | undefined, fallback: string) {
  return original != null && extname(original).toLowerCase() === extname(fallback).toLowerCase() ? original : fallback
}

/** Only keep files outside the model's initial output. Removed resources must stay removed. */
export function supportingFiles(input: Files, managed: Files): Files {
  return markRaw(Object.fromEntries(Object.entries(input).filter(([path]) => !Object.hasOwn(managed, path))))
}

export function addFiles(target: Files, ...groups: Files[]) {
  for (const files of groups) {
    for (const [path, file] of Object.entries(files)) {
      if (Object.hasOwn(target, path) && target[path] !== file) throw new Error('Conflicting files at ' + path)
      Object.defineProperty(target, path, { value: file, enumerable: true, configurable: true, writable: true })
    }
  }
  return target
}

// File identity survives an in-memory History round-trip even when the document has no ID.
const editorIds = new WeakMap<File, Map<string, string>>()

export function editorId(file: File | undefined, key = '') {
  return file == null ? undefined : editorIds.get(file)?.get(key)
}

export function rememberId(file: File, id: string, key = '') {
  let ids = editorIds.get(file)
  if (ids == null) {
    ids = new Map()
    editorIds.set(file, ids)
  }
  ids.set(key, id)
  return file
}

/** An absent script and an explicitly empty script have the same editor value. */
export class TextSource {
  constructor(
    private file: File | undefined,
    private initial: string
  ) {
    markRaw(this)
  }

  export(name: string, current: string) {
    return current === this.initial ? this.file : fromText(name, current)
  }
}
