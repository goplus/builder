# Model conventions

Follow the [Project specification](../../../project-spec/README.md) for shared read/write behavior. Update its rules and test cases alongside contract changes.

Callers read model properties directly and edit model state through explicit methods.
For example, read `project.lessonCode` and call `project.setLessonCode(code)` to update it.
Follow this convention in tests as well.

- Document the role of public model APIs with concise JSDoc, especially fields with domain-specific meaning. Put the comment directly above the declaration and explain who uses the value, what it represents, or any behavior a caller needs to know. Keep internal storage details with the code that loads or exports the model. A field comment can also cover its straightforward setter.
- Group class members by the property or collection they operate on. Keep a field near its getter, setter, or collection methods so readers can see how it is used and changed.
- For observable editor models, return `reactive(this)` from the constructor. When setting up a computed value in the constructor, read its dependencies through that reactive instance.
- Let the parent model manage its child collections. Its add and remove methods maintain related state such as parent references, valid names, ordering, and the default selection.
- Share path definitions between loading and exporting. Use constants for fixed paths and functions for paths derived from values such as resource names.
- For data specific to XBuilder's editor or project management, prefix serialized fields with `builder_` (e.g. `builder_id` for a stable editor ID) and standalone filenames with `builder-` (e.g. `builder-meta.json` for XBP project metadata). Game and course data use their domain names, such as `zorder` for drawing order and `path` for a course media file. Each format defines which values are required and how to handle missing ones.
- When loading files, convert stored values to the values the editor uses. Convert them back when exporting. For example, an animation loads a sound name as a sound ID and exports the current name for that ID.
- Models that own disposable resources register their cleanup with `addDisposable()` or `addDisposer()`. This includes owned child models, tasks, and subscriptions.
