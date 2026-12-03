import { DefaultException } from '@/utils/exception'
import { getStringLengthInCodePoints } from '@/utils/utils'
import { copilotMessageContentMaxLength } from '@/apis/copilot'
import type { Files } from '@/models/common/file'
import instructions from './course-context-instructions.md?raw'

const textFilePath = /\.(gox|spx|json|md|txt)$/i

function materialsTooLong() {
  return new DefaultException({
    en: `The course materials exceed the Copilot limit of ${copilotMessageContentMaxLength} characters.`,
    zh: `课程材料超过了 Copilot 的 ${copilotMessageContentMaxLength} 字限制。`
  })
}

/** Build the editor's one-shot request from the authoring instructions and current draft. */
export async function buildCourseCopilotContextPrompt(title: string, files: Files, signal: AbortSignal) {
  signal.throwIfAborted()
  const paths = Object.keys(files).sort()
  let prompt = ''
  let remaining = copilotMessageContentMaxLength
  function append(section: string) {
    remaining -= getStringLengthInCodePoints(section)
    if (remaining < 0) throw materialsTooLong()
    prompt += section
  }

  append(`${instructions.trim()}\n\nCourse title: ${title}\n\nCourse files:\n`)
  for (const path of paths) append(`- ${path}\n`)

  const decoder = new TextDecoder('utf-8', { ignoreBOM: true })
  for (const path of paths) {
    if (!textFilePath.test(path)) continue
    const content = await files[path]!.arrayBuffer(signal)
    signal.throwIfAborted()
    // Each Unicode code point takes at most four UTF-8 bytes. Skip decoding oversized files.
    if (content.byteLength > remaining * 4) throw materialsTooLong()
    append(`\n\`${path}\`:\n\`\`\`\n${decoder.decode(content)}\n\`\`\`\n`)
  }
  return prompt
}
