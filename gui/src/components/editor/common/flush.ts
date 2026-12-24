import type { Editing } from './editing'

/** Wait for queued transactions, then let the editor finish pending work without holding the lock. */
export function createEditorFlush(editing: Editing, finishEdits?: () => Promise<void>) {
  async function flushEdits() {
    await editing.mutex.runExclusive(() => editing.getSignal().throwIfAborted())
    await finishEdits?.()
  }

  async function flushSaving() {
    await flushEdits()
    await editing.flushSaving()
  }

  return { flushEdits, flushSaving }
}
