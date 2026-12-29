import { describe, expect, it, vi } from 'vitest'
import { toText } from '@/models/common/file'
import { GameProject } from '@/models/game/project'
import { Sprite } from '@/models/game/sprite'
import { DiagnosticSeverity, type CodeEditor } from '@/components/xgo-code-editor'
import { collectGameEditorFeedbackContext } from './feedback'
import { RuntimeOutputKind, type RuntimeOutput } from './editor-state/runtime'

function makeProject({ saved = true } = {}) {
  const project = saved ? new GameProject('alice', 'space') : new GameProject()
  project.setMetadata({ displayName: 'Space' })
  return project
}

function makeCodeEditor(diagnosticWorkspace: () => Promise<unknown>) {
  return {
    diagnosticWorkspace
  } as unknown as CodeEditor
}

describe('collectGameEditorFeedbackContext', () => {
  it('captures editor state with limits applied', async () => {
    const outputs = Array.from({ length: 60 }, (_, i) => ({
      id: i,
      kind: RuntimeOutputKind.Log,
      time: Date.UTC(2026, 0, 1, 0, 0, i),
      message: `log ${i}`
    }))
    outputs.push({
      id: 60,
      kind: RuntimeOutputKind.Error,
      time: Date.UTC(2026, 0, 1, 0, 1),
      message: 'x'.repeat(600),
      source: {
        textDocument: { uri: 'file:///Rocket.spx' },
        range: { start: { line: 7, column: 1 }, end: { line: 7, column: 2 } }
      }
    } as RuntimeOutput)
    const codeEditor = makeCodeEditor(async () => ({
      items: [
        {
          textDocument: { uri: 'file:///Rocket.spx' },
          diagnostics: [
            {
              range: { start: { line: 3, column: 1 }, end: { line: 3, column: 4 } },
              severity: DiagnosticSeverity.Error,
              message: 'undefined: foo'
            }
          ]
        }
      ]
    }))

    const context = await collectGameEditorFeedbackContext(makeProject(), outputs, codeEditor)

    expect(context.project).toEqual({
      identifier: 'alice/space',
      displayName: 'Space'
    })
    expect(context.diagnostics).toEqual([
      { file: 'Rocket.spx', severity: DiagnosticSeverity.Error, line: 3, message: 'undefined: foo' }
    ])
    expect(context.runtimeOutputs).toHaveLength(50)
    expect(context.runtimeOutputs?.[0]).toEqual({
      time: '2026-01-01T00:00:11.000Z',
      kind: RuntimeOutputKind.Log,
      file: null,
      line: null,
      message: 'log 11'
    })
    expect(context.runtimeOutputs?.[49]).toEqual({
      time: '2026-01-01T00:01:00.000Z',
      kind: RuntimeOutputKind.Error,
      file: 'Rocket.spx',
      line: 7,
      message: 'x'.repeat(500)
    })
  })

  it('captures a null identifier for unsaved projects', async () => {
    const context = await collectGameEditorFeedbackContext(makeProject({ saved: false }), [], null)

    expect(context.project).toEqual({ identifier: null, displayName: 'Space' })
  })

  it('returns no diagnostics when the language server is unavailable', async () => {
    const codeEditor = makeCodeEditor(() => Promise.reject(new Error('language server not ready')))

    const context = await collectGameEditorFeedbackContext(makeProject(), [], codeEditor)

    expect(context.diagnostics).toBeUndefined()
    expect(context.runtimeOutputs).toBeUndefined()
  })

  it('removes NUL characters from captured text', async () => {
    const outputs = [{ id: 0, kind: RuntimeOutputKind.Log, time: Date.UTC(2026, 0, 1), message: 'a\0b' }]
    const codeEditor = makeCodeEditor(async () => ({
      items: [
        {
          textDocument: { uri: 'file:///Rocket.spx' },
          diagnostics: [
            {
              range: { start: { line: 1, column: 1 }, end: { line: 1, column: 2 } },
              severity: DiagnosticSeverity.Error,
              message: 'c\0d'
            }
          ]
        }
      ]
    }))

    const context = await collectGameEditorFeedbackContext(makeProject(), outputs, codeEditor)

    expect(context.diagnostics?.[0].message).toBe('cd')
    expect(context.runtimeOutputs?.[0].message).toBe('ab')
  })

  it('captures the original files without waiting for pending edits', async () => {
    const project = makeProject()
    const sprite = new Sprite('Rocket')
    sprite.setCode('v1')
    project.addSprite(sprite)
    const unlock = await project.mutex.lock()
    const pending = collectGameEditorFeedbackContext(
      project,
      [],
      makeCodeEditor(async () => ({ items: [] }))
    )
    unlock()
    sprite.setCode('v2')
    project.setDisplayName('Updated')
    const context = await pending
    expect(context.project?.displayName).toBe('Space')
    const codeFile = Object.entries(context.files!).find(([path]) => path.endsWith('Rocket.spx'))![1]!
    expect(await toText(codeFile)).toBe('v1')
  })

  it('keeps the project details if the files cannot be exported', async () => {
    const project = makeProject()
    vi.spyOn(project, 'exportFiles').mockImplementation(() => {
      throw new Error('export failed')
    })
    const context = await collectGameEditorFeedbackContext(project, [], null)
    expect(context.files).toBeUndefined()
    expect(context.project?.identifier).toBe('alice/space')
  })
})
