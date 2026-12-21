import { reactive } from 'vue'

export type StoredGenVersions<SV> = {
  items: SV[]
  /** Present only in older saves; the viewed version is transient and no longer exported. */
  index?: number
}

/** Ordered list of generation snapshots with a selectable current index. */
export class GenVersions<V> {
  items: V[] = []
  index = -1

  constructor(items: V[] = [], index = -1) {
    this.items = [...items]
    this.index = this.items.length === 0 ? -1 : Math.min(Math.max(Math.trunc(index), 0), this.items.length - 1)
    return reactive(this) as this
  }

  get current(): V | null {
    return this.items[this.index] ?? null
  }

  updateCurrent(updates: Partial<V>) {
    if (this.current != null) Object.assign(this.current, updates)
  }

  /**
   * Appends a new version after truncating any redo branch.
   * When `replaceCurrent` is true (e.g. retrying after a failed version), truncates from `index`
   * so failed attempts do not remain in version history.
   */
  push(version: V, replaceCurrent = false) {
    const cutAt = replaceCurrent ? this.index : this.index + 1
    this.items.splice(Math.max(0, cutAt))
    this.items.push(version)
    this.index = this.items.length - 1
  }

  private select(index: number): V | null {
    const version = this.items[index]
    if (version == null) return null
    this.index = index
    return version
  }

  previous(): V | null {
    return this.select(this.index - 1)
  }

  next(): V | null {
    return this.select(this.index + 1)
  }

  discard(): V | null {
    const initial = this.items[0]
    if (initial == null) return null
    this.index = -1
    this.items.splice(0)
    return initial
  }

  export<SV>(exportItem: (item: V, index: number) => SV): StoredGenVersions<SV> {
    return { items: this.items.map((item, i) => exportItem(item, i)) }
  }

  static load<V, SV>(stored: StoredGenVersions<SV> | null | undefined, loadItem: (item: SV) => V): GenVersions<V> {
    if (stored == null || !Array.isArray(stored.items)) return new GenVersions()
    const items = stored.items.map((item) => loadItem(item))
    // The viewed version is transient browsing state; honor older saves, otherwise start from the latest.
    const index = typeof stored.index === 'number' && Number.isFinite(stored.index) ? stored.index : items.length - 1
    return new GenVersions(items, index)
  }
}
