# Guided course content

Read both files at the content root. Missing either is an error.

| Path                              | Meaning                                                             |
| --------------------------------- | ------------------------------------------------------------------- |
| [`index.json`](index.schema.json) | `entrypoint` is the XBuilder route opened when a learner starts     |
| `prompt.md`                       | Author instructions for Copilot, including Markdown and line breaks |

The route can refer to another project. It does not embed that project.
Editing one file leaves the other value unchanged. Preserve the prompt as
text, including a trailing newline. The [Guided fixture](../tests/roundtrip.json)
uses an editor route and a one-line prompt.
