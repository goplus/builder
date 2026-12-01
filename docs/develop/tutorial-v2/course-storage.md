# Course storage

A course uses the ordinary Project APIs for creation, editing, visibility and releases. Its immutable Project type selects its file format. A `guided-course` project defines a Guided lesson. A `playground-course` project contains an XGo Tutorial program, its assets and the embedded learner project. The backend stores each project's file map and the editor interprets its files. See the [example Playground course](./example-tutorial-course/).

The course detail page is at `/project/:owner/:name`. Its Start button opens `/project/:owner/:name/start`. Guided continues at the XBuilder path in its `index.json`. Playground opens `/project/:owner/:name/playground`, optionally followed by the path within the exercise editor. Learning uses the latest release of a public project when one exists, and otherwise uses the current project if the viewer can access it.

The course editor exports its working draft as a single `.xbp` file. Importing an XBP of the same course type replaces the draft files, title, cover, description, instructions and settings of the open project. A Guided XBP carries the entrypoint that refers to its example Game. To transfer the example Game along with its lessons, export the series archive.

## Series membership

A series stores its owner, kind, display metadata, ordered list of **Project IDs** in `courseIDs`, and optional units. Each unit has an `id`, a title and an ordered `courseIDs` list. When the series has units, concatenating their lists in order must reproduce the series list. An empty unit keeps its identity and its place in the series.

Series management requires `canManageCourses`. When assigning members, the server checks that each project exists, belongs to the series owner, matches the series kind and belongs to at most one series. Changing a project's name preserves its membership. Course Management creates private projects and adds their IDs to the chosen series.

When opened from a series, the editor at `/editor/:owner/:name` and both learning routes take `?series=<seriesID>`. They verify membership before offering series navigation. A Guided session keeps the series as it follows the learner to other pages. Editor preview uses the author's draft and can preview adjacent courses from their working copies.

Series reads omit deleted projects and projects the viewer cannot access from both the series and unit lists. The detail response also includes the current owner, name and display metadata of each visible course project in lesson order. An ordinary Project deletion may leave a stored ID until membership is edited. When an author deletes a whole series through Course Management, the application deletes its projects first.

The previous course and series records use a separate ID space. Production migration uses the old application's series export, package conversion, and import into the new application. Existing course IDs cannot be interpreted as Project IDs.

## Series archives

Course Management exports a `.xbcs.zip` file. Its root `course-series.json` describes the series and references files inside the ZIP. The Guided series below has one lesson, one empty unit and one example Game.

```json
{
  "format": "xbuilder-course-series",
  "version": 4,
  "courseSeries": {
    "kind": "guided",
    "title": "First steps",
    "description": "Explore the example game.",
    "order": 1,
    "thumbnail": { "path": "thumbnails/course-series.png" }
  },
  "courses": [{ "path": "courses/0.xbp" }],
  "units": [
    { "title": "Getting started", "courseCount": 1 },
    { "title": "Next steps", "courseCount": 0 }
  ],
  "projects": [{ "owner": "curator", "name": "example", "path": "projects/0.xbp" }]
}
```

The order of `courses` is the lesson order. Each unit takes the next `courseCount` lessons. Series with no units can omit `units`. A course XBP contains the course project's working files and display metadata, including its title and cover. Playground assets and the embedded exercise stay at their project-relative paths inside that XBP.

For Guided, `projects` identifies the Games opened by lesson entrypoints such as `/editor/curator/example/sprites/Lita/code`. The archive contains one XBP per referenced Game, using its latest public release when available. On import, the author gets a public, released copy of each example. All lessons that shared an example point to the same copy, keeping the editor subpath, query and fragment.

A course entry may include its source `owner` and `name`. The importing account owns the new projects. If a course has no name, import assigns `course-<destinationSeriesID>-<ordinal>`, counting from 1 across all units. A name collision gets a numeric suffix. By default the imported courses are private. Selecting the initial-release option makes all courses in the import public and publishes their first release.

Importing a new series restores its archived `order` when present. Replacing an existing series preserves its ID and position. After the replacement succeeds, Course Management removes the previous course projects. Example Games are separate projects that their owner can continue to use.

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
