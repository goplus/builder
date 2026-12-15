# Common project contract

A standalone project has one storage identity. For example, cloud storage
uses an owner and a project name and tracks revisions, permissions and releases.
The [OpenAPI contract](../../docs/openapi.yaml) defines the HTTP representation.
Its `Project.files` maps paths to universal URLs. Resolve each URL to obtain
the bytes for the content reader. The project type selects their layout.
A read-only project can have an identity. An embedded game has content alone.
Its parent owns the storage record. Exporting the game separately creates a
game snapshot without copying the course's identity, metadata or other files.

[Portable metadata](metadata.schema.json) describes a snapshot. The display
name is presentation text independent of its storage name. Description and
instructions are author text. Extra settings describe art direction and its
source. Thumbnail bytes, an AI description and its associated content hash are
optional metadata stored separately. Preserve an existing pair when copying.
A stale hash must never be replaced by a current hash without updating the
description. See [storage](../storage/README.md) for filenames.

## Content and operations

Paths are case-sensitive, slash-separated, relative to the specified root.
Store text as UTF-8 and JSON as unique-key objects. Treat media as opaque bytes.
A path segment cannot be empty, dot, dot-dot or contain a slash or NUL.
Resolve resource paths against the owning config directory unless the type
specifies another base. Never resolve outside the content root. Reject file
collisions, including collisions with reserved storage names. Directory names
are literal, so `story%25` and `story%` identify different resources.

- Resolve references after discovering the target collection. Preserve order
  where specified. New resources get a fresh opaque string ID wherever the
  writer schema requires one. Generate IDs once for legacy objects lacking
  them. IDs must be unique within the collection used for lookup.
- A rename retains identity and updates owned paths and structured references.
  A copy added alongside its source needs distinct identities. Script text
  requires language-aware edits. A structural operation alone cannot promise
  to rewrite arbitrary expressions in source code.
- Export a consistent snapshot. An edit spanning a course script and learner
  game must be visible in full or absent in full, including when exporting
  just that game. Locks, history, dirty tracking and editor events are local
  session concerns. See [#3866](https://github.com/goplus/builder/issues/3866).
