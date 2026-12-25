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

## Project and cloud storage

`cloudStorage.open(owner, name)` and `cloudStorage.create(project, target)`
both return a new `CloudProject` from the shared `CloudStorage` service.
Read its last known cloud state through
`cloudProject.projectData`. Each open keeps an independent view of the server.

Pass `await cloudProject.getProject()` to the model's `load` method. This decodes
the current draft without another project API request. Individual files may
still need downloading. With `{ preferPublished: true }`, a public project's
latest release supplies the files and thumbnail when available. Reading it
leaves the draft intact.

Cloud file helpers handle file transfers, URL conversion and signing separately.

The detail page and editor can both call `cloudProject.rename(name)` and
`cloudProject.unpublish()`. Renaming leaves pending edits in the current
session. The route guard flushes them under the new name before reloading
the editor. Unpublishing leaves pending edits for autosave, which uses the
new visibility and revision. Both operations work without an editor.
Each CloudProject serializes them with
`save(project)` and `publish(description)`, taking the expected revision
when each operation starts. Uploads leave the editing mutex free.

`project.export()` returns a `ProjectSerialized` snapshot containing only project
metadata and files. A Playground Lesson includes the embedded game's metadata
and files under its configured root. History treats them like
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
The Game editor owns a `ThumbnailUpdater`. StageViewer binds the screenshot
function while mounted. Unmounting cancels pending captures. A Playground
Lesson waits for its active Game viewer and reads missing video dimensions
in the background. Neither task blocks autosave.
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

`editing.flushSaving()` waits for preceding edits and saves pending work even in the same turn as a
change. If a write of A commits after an edit to B, only the record advances.
B stays dirty and is saved with A's returned revision. A failed write leaves
the draft available for retry. A revision conflict blocks further cloud writes.

CloudEditing takes a stable snapshot under the session lock and calls
`cloudProject.scheduleSave()`. The cloud project owns the current saving
task, including offline backups, upload retries and conflict handling. It reports
the saved snapshot through `onSaved`. Editing compares that snapshot with the
current draft to determine `dirty`. The UI reads `saving` and `savingError`
for the current draft.
`loadForEditing()` can recover unsaved work using the editor's confirmation
callbacks. Ordinary `getProject()` reads never consume a backup.

All tabs share one IndexedDB backup. A new backup replaces the previous one
in a single transaction, including the files, owner, name and base revision.
A cloud acknowledgement can clear or update only the matching `backupId`.
The same check applies when discarding a backup after a recovery prompt.
If A commits after B was scheduled, the cloud project backs up B with the new revision
or updates B's existing record. A retained draft with an unknown or stale
revision keeps its original base and blocks cloud writes.

For standalone games using AI interaction, the Game editor debounces
generation of a missing description while online in AutoSave mode. This
includes untouched games and drafts with a revision conflict. It captures the
inputs under the session lock, releases the lock during generation and checks
the inputs again before applying the result. A successful update triggers a
normal save without an undo step. Autosave and navigation do not wait for AI.
The runner and explicit Game export request a missing description. Publishing
also checks its content hash.

Before publishing, prepare the cover and AI description where applicable and
flush the draft. Serialize changes to visibility and release creation with other
cloud writes. Pass the resulting revision to release creation. Retrying after
closing the dialog must also save a previously failed draft, even if preparation
has nothing left to change.

## Integrating an editor

1. Construct the root project and one `Editing` implementation. For a cloud
   draft, call the factory returned by `useCreateEditing()` with
   `(project, cloudProject)`. Create `new History(project, editing.mutex)`.
2. Await `editing.loadProject(ctx)`, then call `editing.startEditing()` once.
   Provide the editor state through the editor's scoped provider. An embedded
   Game receives the lesson's `editing` and `history` as props and provides its
   own Game editor state. Only the owner disposes the session.
   A learner or preview editing a preloaded game can omit the cloud data for
   an effect-free session.
3. Use `history.doAction(action, fn)` for edits and `editing.mutex.runExclusive(fn)`
   for consistent reads. Inside either callback, call the model directly.
   Call `editor.flushSaving()` outside the callback so it can take the lock.
4. Use `project.export()` to observe changes. Treat this shared result as
   immutable. Use `await editor.export()` for downloads and Save As. It waits
   for pending edits and returns the selected project under the session lock.
   Use `writePortableProject(serialized)` to encode a portable copy.

For [local directory editing](https://github.com/goplus/builder/issues/3793),
implement `Editing` in place of `CloudEditing`. Directory reads, reconciliation
and conflict resolution belong to that implementation. Use
`project.export()` to preserve existing metadata during sync. Apply an external edit through one
history action so undo and redo also trigger saves. Keep maintenance files
outside the project snapshot.
