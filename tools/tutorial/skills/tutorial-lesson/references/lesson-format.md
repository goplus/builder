# What a lesson is made of

A lesson is a set of records, each a path and a file. The editor shows them as the parts of a lesson rather than
as directories, but the paths are what gets saved, and they follow one layout:

```text
index.json                     the lesson settings
main_lesson.gox                the lesson program
project/                       the embedded SPX project (its root is named in index.json)
assets/videos/<name>/          one video resource: a manifest plus its payload
assets/images/<name>/          one image resource, same shape (no call addresses images yet)
```

The [original example](../../../../../docs/develop/tutorial-v2/example-tutorial-course/) uses an older program filename.
Save its program as `main_lesson.gox` when using it in the Lesson Editor.

## Settings (`index.json`)

```json
{
  "project": { "type": "spx", "root": "project" },
  "inEditorPath": "/sprites/Lita/code",
  "copilotContext": "Help the learner understand stepTo without writing the solution for them."
}
```

- `project.type` selects the editor the learner gets; `spx` is the only one today.
- `project.root` is the directory holding the embedded project.
- `inEditorPath` is where the learner's editor opens when the lesson starts.
- `copilotContext` is what the **learner's** Copilot is told about this lesson. It is the author's instructions
  for the assistant sitting next to the learner, not for the assistant helping the author.

The lesson's title and thumbnail are not in here: they are project metadata and can be edited in the lesson editor.

## Resources

A resource is a directory holding a manifest (`index.json`) and one payload file. The directory name is the
resource's name, and that name is the whole address: `showVideo "step-to"` finds `assets/videos/step-to/`
whatever its payload is called. Names are unique within each type of resource, so a video and an image may
share one. The manifest points at the payload and carries an editor-managed id; the editor
writes both, so a lesson program never reads a manifest and never needs a path.

Adding a video in the editor happens on the videos page: the page decides the directory and the manifest, and
the name comes from the file and is made unique. Renaming a video renames what the program addresses, so the
program has to be updated with it.

Videos are the only resources the program can address (`showVideo`). Pictures under `assets/images/` are kept with
the lesson too, but the editor does not show them yet and no call addresses them.

## Other records

Saving writes exactly the records described here, so any other record a lesson carries is not kept.

## Saving

Saving uploads the changed files and writes the lesson's content. It does not publish, and it does not touch the
title or the thumbnail. Preview does not save: it runs a snapshot of the working copy, so the lesson can be
tried before anything is written.

## Optional video dimensions

A video manifest at `assets/videos/<name>/index.json` may include `width` and `height`,
in pixels, alongside `path` and the optional `builder_id`:

```json
{ "path": "intro.mp4", "width": 1920, "height": 1080 }
```

Dimensions are valid only when both are positive integers. Missing, partial or invalid
values mean unknown dimensions and do not prevent loading the resource. Tutorial
projects are not required to include these fields. Valid dimensions survive load/save
and project import/export.
