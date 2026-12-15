import { describe, expect, it } from 'vitest'
import { DiagnosticSeverity, type Diagnostic } from '../../common'
import { mapBaselineDiagnostics, presentEditingDiagnostics } from './presentation'

function error(message: string, line: number, column = 1, length = 1): Diagnostic {
  return {
    origin: 'static',
    severity: DiagnosticSeverity.Error,
    message,
    range: { start: { line, column }, end: { line, column: column + length } }
  }
}

describe('mapBaselineDiagnostics', () => {
  it('moves intact errors with ordered multi-line edits and drops errors where the original token was edited', () => {
    const before = 'println oldName\r\nprintln otherName\r\n'
    const inserted = 'println "🐿"\r\n'
    const after = inserted + before.replace('otherName', '1')
    const otherStart = before.indexOf('otherName')
    const edits = [
      { start: otherStart, end: otherStart + 'otherName'.length, text: '1' },
      { start: 0, end: 0, text: inserted }
    ]
    const old = error('undefined: oldName', 1, 9, 7)
    const repaired = error('undefined: otherName', 2, 9, 9)
    expect(mapBaselineDiagnostics([old, repaired], before, after, edits)).toEqual([
      { ...old, range: error('', 2, 9, 7).range, sourceRange: error('', 2, 9, 7).range }
    ])
  })

  it('discards old ranges when the changes cannot reconstruct the current source', () => {
    const old = error('undefined: oldName', 1, 9, 7)
    expect(mapBaselineDiagnostics([old], 'println oldName', '\nprintln oldName', [])).toEqual([])
  })
})

describe('presentEditingDiagnostics', () => {
  it('uses the current diagnostic object and defers an identical error reported at a new position', () => {
    const previous = { ...error('undefined: name', 2, 9, 4), lspData: 'old' }
    const current = { ...previous, lspData: 'current' }
    const elsewhere = { ...error('undefined: name', 4, 9, 4), lspData: 'elsewhere' }
    const visible = presentEditingDiagnostics([current, elsewhere], [previous], true)
    expect(visible).toEqual([current])
    expect(visible[0]).toBe(current)
  })

  it('compares the original location if a zero-width diagnostic has a wider rendered range', () => {
    const point = { line: 1, column: 4 }
    const old = { ...error('expected operand', 1, 4), sourceRange: { start: point, end: point } }
    const current = { ...old, range: error('expected operand', 2, 1).range }
    expect(presentEditingDiagnostics([current], [old], true)).toEqual([current])
  })

  it('keeps an untouched old semantic error during parser recovery, then removes it once the report is conclusive', () => {
    const old = error('undefined: name', 4, 9, 4)
    const newSyntaxError = error("expected operand, found ','", 2, 5)
    const otherNewError = error('undefined: anotherName', 6, 9, 11)
    const recovering = presentEditingDiagnostics([newSyntaxError], [old], true)
    expect(recovering).toEqual([old])
    expect(presentEditingDiagnostics([newSyntaxError], recovering, false)).toEqual([newSyntaxError, old])
    expect(presentEditingDiagnostics([otherNewError], recovering, true)).toEqual([])
  })
})
