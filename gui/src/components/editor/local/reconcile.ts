import type { Files } from '@/models/common/file'
import { changes, same } from '@/models/common/localdir'

export type Versions = { disk: Files; editor: Files }
export type Resolution = Versions & { choice: 'disk' | 'editor' }

export async function reconcile(base: Versions, editor: Files, disk: Files, resolution?: Resolution) {
  const merged = { ...disk }
  const conflicts: string[] = []
  const writes: string[] = []
  for (const path of await changes(base.editor, editor)) {
    if (await same(editor[path], disk[path])) continue
    if (!(await same(base.disk[path], disk[path]))) {
      if (
        !resolution ||
        !(await same(resolution.disk[path], disk[path])) ||
        !(await same(resolution.editor[path], editor[path]))
      ) {
        conflicts.push(path)
        continue
      }
      if (resolution.choice === 'disk') continue
    }
    writes.push(path)
    if (editor[path]) merged[path] = editor[path]
    else delete merged[path]
  }
  const external: string[] = []
  for (const path of await changes(base.disk, disk)) {
    if (!writes.includes(path) && !(await same(editor[path], disk[path]))) external.push(path)
  }
  return { merged, writes, conflicts, external }
}
