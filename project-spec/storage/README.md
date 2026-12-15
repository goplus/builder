# Storage mappings

| Logical data                                              | XBP entry or portable directory path |
| --------------------------------------------------------- | ------------------------------------ |
| [Portable JSON metadata](../project/metadata.schema.json) | `builder-meta.json`                  |
| Optional thumbnail                                        | `builder-thumbnail.<extension>`      |
| Optional AI description                                   | `builder-ai-description.md`          |
| Optional hash text                                        | `builder-ai-description.hash`        |
| Type-specific content                                     | All owned paths directly at the root |

## XBP

An XBP is a ZIP with the above entries and no enclosing folder. Extract the
reserved entries before handing the remaining files to the content reader.
Accept at most one thumbnail. Use its MIME extension when writing, with
`jpg` as the GUI fallback. A missing metadata file or an absent or null type
selects `game` for legacy archives. Reject other unknown types.
Write the explicit type on every new archive. Omit absent optional properties.
Cloud ID, owner, name, timestamps, visibility and revision are outside the
portable JSON. An archive filename may suggest a name but cannot establish
identity. A fresh full export contains the modeled files only.

**Interoperability note.** The GUI archive writer accepts `extraSettings`
when supplied, but the current Game model omits it from exported metadata.
Preserve supplied settings when copying an archive. A missing value does
not establish that the author deliberately cleared the settings.

## Local directory convention

A portable directory uses the same root layout without ZIP compression.
A content-only directory may instead be opened with an explicit type from
the caller. For example, an existing Playground checkout can begin directly
with `index.json` and `main_course.gox`. Do not infer a game from missing
metadata in that case. Require an unambiguous type from metadata or the
caller and report conflicting types. Keep a content-only directory free of
added metadata on save unless converting to a portable project.

In-place tools must distinguish owned files from unrelated files such as a
scene README. Never replace a checkout with a fresh full export. Leave
unaffected bytes alone, including JSON formatting. This convention defines
the mapping for local tools. Directory watching, simultaneous writes and
conflict handling belong to [#3793](https://github.com/goplus/builder/issues/3793).
