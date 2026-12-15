import { DiagnosticSeverity, type Diagnostic, type Position, type Range } from '../../common'

type OffsetRange = { start: number; end: number }
type Edit = OffsetRange & { text: string }

// A syntax error can prevent the language server from reporting an untouched semantic error.
function isParserRecovery(message: string) {
  return (
    /^expected (?:operand|statement|declaration|type|'[),;\]}]'), found (?:'[^'\r\n]+'|[A-Za-z_]\w*|newline)$/.test(
      message
    ) || /^missing ','(?: before newline)? in argument list$/.test(message)
  )
}

function offsetAt(source: string, position: Position): number | null {
  if (position.line < 1 || position.column < 1) return null
  const lines = source.split('\n')
  const line = lines[position.line - 1]
  if (line == null) return null
  const width = line.endsWith('\r') ? line.length - 1 : line.length
  if (position.column > width + 1) return null
  let offset = position.column - 1
  for (let i = 0; i < position.line - 1; i++) offset += lines[i].length + 1
  return offset
}

function positionAt(source: string, offset: number): Position {
  let line = 1
  let start = 0
  for (let i = 0; i < offset; i++) {
    if (source[i] === '\n') {
      line++
      start = i + 1
    }
  }
  return { line, column: offset - start + 1 }
}

function offsets(source: string, range: Range): OffsetRange | null {
  const start = offsetAt(source, range.start)
  const end = offsetAt(source, range.end)
  if (start == null || end == null || end < start) return null
  return { start, end }
}

function mapOffsets(range: OffsetRange, edits: Edit[], source: string): OffsetRange | null {
  let { start, end } = range
  for (const edit of edits) {
    const delta = edit.text.length - (edit.end - edit.start)
    if (edit.end <= start) {
      start += delta
      end += delta
    } else if (edit.start < end) return null
  }
  if (start < 0 || end < start || end > source.length) return null
  return { start, end }
}

function toRange(source: string, range: OffsetRange): Range {
  return { start: positionAt(source, range.start), end: positionAt(source, range.end) }
}

function sameDiagnostic(first: Diagnostic, second: Diagnostic) {
  const a = first.sourceRange ?? first.range
  const b = second.sourceRange ?? second.range
  return (
    first.origin === second.origin &&
    first.severity === second.severity &&
    first.message === second.message &&
    a.start.line === b.start.line &&
    a.start.column === b.start.column &&
    a.end.line === b.end.line &&
    a.end.column === b.end.column
  )
}

function validRange(range: OffsetRange, source: string) {
  return range.start >= 0 && range.end >= range.start && range.end <= source.length
}

function matchesEdits(baselineSource: string, source: string, edits: Edit[]) {
  let edited = baselineSource
  for (const edit of edits) {
    if (!validRange(edit, edited)) return false
    edited = edited.slice(0, edit.start) + edit.text + edited.slice(edit.end)
  }
  return edited === source
}

function mapBaselineDiagnostic<T extends Diagnostic>(
  diagnostic: T,
  baselineSource: string,
  source: string,
  edits: Edit[]
) {
  const original = offsets(baselineSource, diagnostic.sourceRange ?? diagnostic.range)
  if (original == null) return null
  const mapped = mapOffsets(original, edits, source)
  if (mapped == null) return null
  const rendered = offsets(baselineSource, diagnostic.range)
  const mappedRendered = rendered == null ? mapped : mapOffsets(rendered, edits, source) ?? mapped
  return { ...diagnostic, range: toRange(source, mappedRendered), sourceRange: toRange(source, mapped) }
}

/** Remap intact spans while a check is pending. Each edit addresses the source immediately before it. */
export function mapBaselineDiagnostics<T extends Diagnostic>(
  baseline: T[],
  baselineSource: string,
  source: string,
  edits: Edit[]
) {
  if (baseline.length === 0 || !matchesEdits(baselineSource, source, edits)) return []
  const result: T[] = []
  for (const diagnostic of baseline) {
    const mapped = mapBaselineDiagnostic(diagnostic, baselineSource, source, edits)
    if (mapped != null) result.push(mapped)
  }
  return result
}

function isStaticError(diagnostic: Diagnostic) {
  return diagnostic.origin === 'static' && diagnostic.severity === DiagnosticSeverity.Error
}

/** While deferring, show only static errors that were already visible. */
export function presentEditingDiagnostics<T extends Diagnostic>(diagnostics: T[], previous: T[], defer: boolean): T[] {
  const presented = defer
    ? diagnostics.filter(
        (diagnostic) => !isStaticError(diagnostic) || previous.some((visible) => sameDiagnostic(visible, diagnostic))
      )
    : diagnostics
  if (!diagnostics.some((diagnostic) => isStaticError(diagnostic) && isParserRecovery(diagnostic.message))) {
    return presented
  }
  const retained = previous.filter(
    (diagnostic) =>
      isStaticError(diagnostic) &&
      !isParserRecovery(diagnostic.message) &&
      !presented.some((current) => sameDiagnostic(current, diagnostic))
  )
  return retained.length === 0 ? presented : [...presented, ...retained]
}
