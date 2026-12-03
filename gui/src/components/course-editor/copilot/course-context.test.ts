import { describe, expect, it, vi } from 'vitest'
import { copilotMessageContentMaxLength } from '@/apis/copilot'
import { File, fromText } from '@/models/common/file'
import instructions from './course-context-instructions.md?raw'
import { buildCourseCopilotContextPrompt } from './course-context'

describe('buildCourseCopilotContextPrompt', () => {
  it('includes the editor request, lists files in path order and inlines only course text', async () => {
    const loadVideo = vi.fn()
    const prompt = await buildCourseCopilotContextPrompt(
      'Moon jump',
      {
        'project/Lita.SPX': fromText('Lita.SPX', 'stepTo Moon'),
        'main_course.gox': fromText('main_course.gox', 'onStart => { showVideo "intro" }'),
        'assets/intro.webm': new File('intro.webm', loadVideo),
        'index.json': fromText('index.json', '{"project":{"root":"project"}}')
      },
      new AbortController().signal
    )

    expect(prompt).toBe(`${instructions.trim()}

Course title: Moon jump

Course files:
- assets/intro.webm
- index.json
- main_course.gox
- project/Lita.SPX

\`index.json\`:
\`\`\`
{"project":{"root":"project"}}
\`\`\`

\`main_course.gox\`:
\`\`\`
onStart => { showVideo "intro" }
\`\`\`

\`project/Lita.SPX\`:
\`\`\`
stepTo Moon
\`\`\`
`)
    expect(loadVideo).not.toHaveBeenCalled()
  })

  it('counts the full message in Unicode code points and accepts the exact limit', async () => {
    const build = (body: string) =>
      buildCourseCopilotContextPrompt('Moon', { 'notes.md': fromText('notes.md', body) }, new AbortController().signal)
    const framingLength = (await build('')).length
    const body = '🌙'.repeat(copilotMessageContentMaxLength - framingLength)

    await expect(build(body)).resolves.toContain(body)
    await expect(build(body + '✨')).rejects.toThrow(`${copilotMessageContentMaxLength} characters`)
  })

  it('stops before loading content when the file list exceeds the limit', async () => {
    const load = vi.fn()
    await expect(
      buildCourseCopilotContextPrompt(
        'Moon',
        { ['a'.repeat(copilotMessageContentMaxLength) + '.txt']: new File('notes.txt', load) },
        new AbortController().signal
      )
    ).rejects.toThrow(`${copilotMessageContentMaxLength} characters`)
    expect(load).not.toHaveBeenCalled()
  })

  it('cancels a pending text file read', async () => {
    const controller = new AbortController()
    const read = vi.fn(() => new Promise<ArrayBuffer>(() => {}))
    const promise = buildCourseCopilotContextPrompt(
      'Moon',
      { 'notes.txt': new File('notes.txt', read) },
      controller.signal
    )

    controller.abort()

    await expect(promise).rejects.toBe(controller.signal.reason)
    expect(read).toHaveBeenCalledWith(expect.objectContaining({ aborted: true }))
  })
})
