# Editing a project

[Project responsibilities](https://github.com/goplus/builder/issues/3866)
and [metadata-only edits](https://github.com/goplus/builder/issues/3896)
share one question. Which version of which project does an operation need?

| Operation | What to read or restore | Who coordinates it |
| --- | --- | --- |
| Edit a standalone Game | Game metadata and content | Game editor |
| Change the lesson script and a sprite in one action | Lesson and embedded Game together | Lesson editor, one undo step |
| Export just the embedded Game | Game metadata and content after the current lesson edit finishes | The same lesson editor |
| Read a stored project | Project and its storage record | No editing session required |
| Open one draft in two tabs | A working copy per tab | Separate histories and locks, cloud writes checked against the record revision |

## Project and record

Cloud reads return a pair. Pass `data.project` to the model's `load` method.
Use `data.record` for the owner, URL, permissions and revision, even on a
read-only page. The editor keeps its own reactive copy in `CloudEditing.record`.
A save takes the exported project and the target record and returns just the
updated record. The local draft cache keeps the owner, name and base revision
beside the project and still reads the original flat IndexedDB format.

Snapshots and exports both use `ProjectSerialized`, which contains only project
metadata and files. A Playground Lesson includes the embedded game's metadata
and files under its configured root in both cases. History treats them like
any other lesson files. The game has no separate cloud record.

Snapshot reads are synchronous and stable between changes. They never take a
screenshot, generate an AI description or fetch video dimensions. Restoring a
snapshot replaces all editable fields, including absent values and the AI
description and its hash. A project's type is fixed for the editor's lifetime.

The storage record supplies identity, revision, timestamps, visibility and release
state. A save can advance the record without changing the editable snapshot.
Undo after publishing changes the draft only. The release remains available.

## Editing session

Editing owns the session mutex because saving and exporting need consistent
reads even when no undo step is involved. The editor passes that mutex to
History, which uses it privately for actions, undo and redo. Editing needs no
reference to History. A nested editor borrows both objects from its parent.
The standalone code editor widget can use History with its default mutex.

Models never acquire the session lock, so a lesson transaction can read or
load its game without re-entering it.
An editor's `flushEdits()` waits for queued transactions and releases the
mutex before waiting for pending cover captures. When a Game lacks a cover,
the editor requests one if a viewer is available. Leaving an untouched draft
can therefore save a new cover. A failed screenshot does not prevent saving.
A Playground Lesson also checks its video dimensions and applies the same
cover policy to its embedded Game.
Take the mutex again for a consistent read. Release it before uploading
files or waiting for a cloud commit.

User edits such as changing a title, choosing a lesson cover or importing an XBP
are actions. Submitting a changed description and instructions records a single
action even if publication later fails. Automatic thumbnails and AI descriptions
participate in snapshots and saving without introducing undo steps.

## Saving and publishing

History, dirty tracking and autosave use the same snapshot boundary.
Autosave can write while a screenshot is pending. A completed cover triggers
another save. Explicit saves use `editor.flushSaving()` to finish edits first,
then call `editing.flushSaving()`. Route changes do this even for a clean
autosaving draft because a pending cover can still make it dirty.

The storage flush
waits for preceding edits and saves pending work even in the same turn as a
change. If a write of A commits after an edit to B, only the record advances.
B stays dirty and is saved with A's returned revision. A failed write leaves
the draft available for retry. A revision conflict blocks further cloud writes.

Before publishing, prepare the cover and AI description where applicable and
flush the draft. Serialize changes to visibility and release creation with other
cloud writes. Pass the resulting revision to release creation. Retrying after
closing the dialog must also save a previously failed draft, even if preparation
has nothing left to change.

## Integrating an editor

1. Construct the root project and one `Editing` implementation. For a cloud
   draft, call the factory returned by `useCreateEditing()` with
   `(project, cloudData)`. Create `new History(project, editing.mutex)`.
2. Await `editing.loadProject(ctx)`, then call `editing.startEditing()` once.
   Provide the editor state through the editor's scoped provider. An embedded
   Game receives the lesson's `editing` and `history` as props and provides its
   own Game editor state. Only the owner disposes the session.
   A learner or preview editing a preloaded game can omit the cloud data for
   an effect-free session.
3. Use `history.doAction(action, fn)` for edits and `editing.mutex.runExclusive(fn)`
   for consistent reads. Inside either callback, call the model directly.
   Call `editor.flushSaving()` outside the callback so it can take the lock.
4. Use `project.snapshot()` to observe changes. For a portable copy, call
   `writePortableProject(serialized)` on the result of `project.export()`.

For [local directory editing](https://github.com/goplus/builder/issues/3793),
implement `Editing` in place of `CloudEditing`. Directory reads, reconciliation
and conflict resolution belong to that implementation. Use
`project.export(signal, { updateThumbnail: false, ensureAIDescription: false })`
to preserve existing metadata during sync. Apply an external edit through one
history action so undo and redo also trigger saves. Keep maintenance files
outside the project snapshot.
