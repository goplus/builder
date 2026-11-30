# Course storage

A course uses the ordinary Project APIs for creation, editing, visibility and releases. Its immutable Project type selects its file format. A `guided-course` project defines a Guided lesson. A `playground-course` project contains an XGo Tutorial program, its assets and the embedded learner project. The backend stores each project's file map and the editor interprets its files. See the [example Playground course](./example-tutorial-course/).

## Series membership

A series stores its owner, kind, display metadata, ordered list of **Project IDs** in `courseIDs`, and optional units. Each unit has an `id`, a title and an ordered `courseIDs` list. When the series has units, concatenating their lists in order must reproduce the series list. An empty unit keeps its identity and its place in the series.

Series management requires `canManageCourses`. When assigning members, the server checks that each project exists, belongs to the series owner, matches the series kind and belongs to at most one series. Changing a project's name preserves its membership. Course Management creates private projects and adds their IDs to the chosen series.

Series reads omit deleted projects and projects the viewer cannot access from both the series and unit lists. The detail response also includes the current owner, name and display metadata of each visible course project in lesson order. An ordinary Project deletion may leave a stored ID until membership is edited. When an author deletes a whole series through Course Management, the application deletes its projects first.

The previous course and series records use a separate ID space. Production migration uses the old application's series export, package conversion, and import into the new application. Existing course IDs cannot be interpreted as Project IDs.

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

These fields remain part of the opaque Tutorial project content; they do not require
Course API changes or database migrations.
