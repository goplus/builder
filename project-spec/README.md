# XBuilder Project specification

This specification describes how to interpret and store XBuilder project
data. It applies to any tool or service that reads or writes that data.

Every [Project](project/README.md) has **Metadata** and **Content**.
Metadata identifies the Project Type, which defines the structure of the
Content and any type-specific metadata fields. [Storage mappings](storage/README.md) show
where both parts appear in an XBP archive or local directory.

| Project type                                     | Content                                            |
| ------------------------------------------------ | -------------------------------------------------- |
| [game](game/README.md)                           | [SPX](spx/README.md) with Builder editing data     |
| [guided-lesson](guided-lesson/README.md)         | Starting page and author prompt                    |
| [playground-lesson](playground-lesson/README.md) | Lesson program, media and an embedded Game Project |

Each lesson project represents one lesson in a course. Guided and Playground
describe how the lesson is taught.

## How to read this specification

- Markdown defines the meaning of project data and the relationships
  between files. Draft 2020-12 schemas define the structure of stored JSON.
  Optional fields may be absent. A JSON null requires explicit permission.
  Objects allow extensions unless closed by a schema.
- A project can contain valid JSON documents and still have missing files,
  broken references or duplicate resource IDs. For example, a sprite name
  at `exercise/assets/index.json#/zorder/1` may have no matching sprite.
- Compare JSON by value, preserving meaningful array order. ZIP timestamps,
  compression and JSON formatting do not affect project meaning.

See [Using the specification](usage/README.md) to install the package,
validate project files and test your implementation.
