import type { Editing } from './editing'

/** An embedded editor exports its own project while sharing the parent's transaction lock. */
export function createEditorFlush(editing: Editing, finishEdits?: () => Promise<void>, project = editing.project) {
  async function flushEdits() {
    await editing.mutex.runExclusive(() => editing.getSignal().throwIfAborted())
    await finishEdits?.()
  }

  async function flushSaving() {
    await flushEdits()
    await editing.flushSaving()
  }

  async function exportProject() {
    await flushEdits()
    return editing.mutex.runExclusive(() => {
      editing.getSignal().throwIfAborted()
      return project.export()
    })
  }

  return { flushEdits, flushSaving, export: exportProject }
}
