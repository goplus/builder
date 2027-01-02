import { effectScope, watch } from 'vue'
import { type Files } from '../../common/file'
import { type FileEntry, fixedFile, FSScope, type IFS } from '../../common/fs'

/** A draft owns a changing set of files. Save them with the project but omit them from gameplay. */
export class GenerationFiles extends FSScope {
  // The task can outlive the component which added it.
  private readonly effects = effectScope(true)

  constructor(directory: IFS, produce: () => Files, loadedConfigPath?: string) {
    super(directory)
    const entries = new Map<string, FileEntry>()

    const sync = (files: Files) => {
      for (const [path, file] of Object.entries(files)) {
        if (file == null) continue
        const entry = entries.get(path)
        if (entry) {
          if (entry.file !== file) entry.setSource(file)
        } else if (loadedConfigPath != null && this.get(path) === file) {
          // Only claim media actually read at this path. Regenerated names can collide
          // with unrelated input, even when loading an existing draft.
          entries.set(path, this.open(path).fixPath())
        } else {
          entries.set(path, fixedFile(this, path, file, path === loadedConfigPath))
        }
      }
      for (const [path, entry] of entries) {
        if (files[path] != null) continue
        entry.release()
        entries.delete(path)
      }
      loadedConfigPath = undefined
    }

    try {
      // Edits and History snapshots can run in the same tick.
      this.effects.run(() => watch(produce, sync, { immediate: true, flush: 'sync' }))
    } catch (error) {
      this.dispose()
      throw error
    }
  }

  override dispose() {
    this.effects.stop()
    super.dispose()
  }
}
