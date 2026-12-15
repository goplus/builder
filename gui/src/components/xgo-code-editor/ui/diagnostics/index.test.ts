import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, shallowRef } from 'vue'
import { fromText, type Files } from '@/models/common/file'
import { DiagnosticSeverity, type Diagnostic, type Position } from '../../common'
import type { ProvidedDiagnostic } from '../../diagnostics'
import type { CodeEditorUIController } from '../code-editor-ui'
import { DiagnosticsController } from '.'

const controllers: DiagnosticsController[] = []
beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  controllers.splice(0).forEach((controller) => controller.dispose())
  vi.useRealTimers()
})

function problem(message = 'Missing argument', line = 2, origin: Diagnostic['origin'] | null = 'static'): Diagnostic {
  return {
    message,
    severity: DiagnosticSeverity.Error,
    range: { start: { line, column: 2 }, end: { line, column: 6 } },
    ...(origin == null ? {} : { origin })
  }
}

function positionAt(source: string, offset: number): Position {
  const lines = source.slice(0, offset).split('\n')
  return { line: lines.length, column: lines[lines.length - 1].length + 1 }
}

function problemAt(source: string, target: string, message: string, options: Partial<Diagnostic> = {}): Diagnostic {
  const offset = source.indexOf(target)
  if (offset < 0) throw new Error(`Missing fixture target: ${target}`)
  const range = { start: positionAt(source, offset), end: positionAt(source, offset + target.length) }
  return { ...problem(message), range, sourceRange: range, ...options }
}

function problemAtOffset(source: string, offset: number, message: string, length = 1): Diagnostic {
  const range = { start: positionAt(source, offset), end: positionAt(source, offset + length) }
  return { ...problem(message), range, sourceRange: range }
}

function providedProblem(diagnostic: Diagnostic, token: string): ProvidedDiagnostic {
  const range = diagnostic.sourceRange ?? diagnostic.range
  return {
    ...diagnostic,
    lspDiagnostic: {
      range: {
        start: { line: range.start.line - 1, character: range.start.column - 1 },
        end: { line: range.end.line - 1, character: range.end.column - 1 }
      },
      severity: 1,
      message: diagnostic.message,
      code: 'missing-argument',
      source: 'xgols',
      data: { token, fixes: [{ title: 'Complete argument', edit: { text: '100' } }], opaque: { version: 2 } }
    }
  }
}

function setup(simpleMode = true, initialDiagnostics: Diagnostic[] = [], initialSource = 'onStart {\n\tstep 10\n}\n') {
  let source = initialSource
  let ownerSource = source
  let version = 1
  let focused = true
  const files = shallowRef<Files>({
    'Lita.spx': fromText('Lita.spx', source),
    'helpers.spx': fromText('helpers.spx', 'var distance = 10')
  })
  const diagnostics = shallowRef(initialDiagnostics)
  const listeners = new Map<string, (event?: any) => void>()
  const event = (name: string) => (listener: (value: any) => void) => {
    listeners.set(name, listener)
    return { dispose: () => listeners.delete(name) }
  }
  const model = { getVersionId: () => version }
  const createDocument = () => ({ id: { uri: 'file:///Lita.spx' }, getValue: () => source, monacoTextModel: model })
  const activeDocument = shallowRef(createDocument())
  const codeInput = document.createElement('div')
  const provideDiagnostics = vi.fn(async () => diagnostics.value)
  const provider = shallowRef({ provideDiagnostics, on: () => () => {} })
  const ui = {
    simpleMode,
    get activeTextDocument() {
      return activeDocument.value
    },
    project: {
      exportFiles: () => files.value,
      getCodeOwner: (path: string) => (path === 'Lita.spx' ? { getCode: () => ownerSource } : null)
    },
    codeEditor: {
      get diagnosticsProvider() {
        return provider.value
      }
    },
    editor: {
      getValue: () => source,
      getDomNode: () => codeInput,
      hasTextFocus: () => focused,
      onDidChangeModel: event('model'),
      onDidChangeModelContent: event('content'),
      onDidChangeCursorPosition: event('cursor'),
      onDidBlurEditorText: event('blur'),
      onMouseLeave: event('mouseLeave'),
      onDidScrollChange: event('scroll'),
      onDidPaste: event('paste'),
      onDidCompositionStart: event('compositionStart'),
      onDidCompositionEnd: event('compositionEnd')
    }
  } as unknown as CodeEditorUIController
  const controller = new DiagnosticsController(ui)
  controllers.push(controller)
  controller.init()
  async function settle() {
    await nextTick()
    await vi.advanceTimersByTimeAsync(110)
    await nextTick()
  }
  function emit(name: string, value?: any) {
    if (name === 'blur') focused = false
    listeners.get(name)?.(value)
  }
  function edit(nextSource = 'onStart {\n\tstep\n}\n', overrides: Record<string, unknown> = {}) {
    const previous = source
    let start = 0
    while (start < previous.length && start < nextSource.length && previous[start] === nextSource[start]) start++
    let end = previous.length
    let nextEnd = nextSource.length
    while (end > start && nextEnd > start && previous[end - 1] === nextSource[nextEnd - 1]) {
      end--
      nextEnd--
    }
    const text = nextSource.slice(start, nextEnd)
    source = nextSource
    ownerSource = nextSource
    version++
    files.value = { ...files.value, 'Lita.spx': fromText('Lita.spx', source) }
    const rangeStart = positionAt(previous, start)
    const rangeEnd = positionAt(previous, end)
    emit('content', {
      versionId: version,
      isFlush: false,
      isUndoing: false,
      isRedoing: false,
      changes: [
        {
          range: {
            startLineNumber: rangeStart.line,
            startColumn: rangeStart.column,
            endLineNumber: rangeEnd.line,
            endColumn: rangeEnd.column
          },
          rangeOffset: start,
          rangeLength: end - start,
          text
        }
      ],
      ...overrides
    })
  }
  function switchDocument() {
    source = 'onStart {\n\tturn\n}\n'
    ownerSource = source
    version = 1
    activeDocument.value = createDocument()
    files.value = { ...files.value, 'Lita.spx': fromText('Lita.spx', source) }
    emit('model')
  }
  return {
    controller,
    diagnostics,
    provideDiagnostics,
    codeInput,
    settle,
    edit,
    emit,
    switchDocument,
    setFocused: (value: boolean) => {
      focused = value
    },
    setOwnerSource: (value: string) => {
      ownerSource = value
    },
    changeOtherFile: () => {
      files.value = { ...files.value, 'helpers.spx': fromText('helpers.spx', 'var distance = "changed"') }
    },
    replaceProvider: (result: Diagnostic[]) => {
      const replacement = vi.fn(async () => result)
      provider.value = { provideDiagnostics: replacement, on: () => () => {} }
      return replacement
    }
  }
}

describe('Current diagnostics for quickfixes', () => {
  it.each([true, false])(
    'keeps the latest complete LSP payload and object identities (simpleMode=%s)',
    async (simpleMode) => {
      const diagnostic = providedProblem(problem(), 'current-report')
      const report = [diagnostic]
      const test = setup(simpleMode, report)
      expect(test.controller.currentDiagnostics).toBeNull()
      await test.settle()
      expect(test.controller.currentDiagnostics).toBe(report)
      expect(test.controller.currentDiagnostics?.[0]).toBe(diagnostic)
      expect(test.controller.currentDiagnostics?.[0].lspDiagnostic).toBe(diagnostic.lspDiagnostic)
      expect(test.controller.currentDiagnostics?.[0].lspDiagnostic?.data).toBe(diagnostic.lspDiagnostic?.data)
      expect(test.controller.currentDiagnostics?.[0].lspDiagnostic?.data).toEqual({
        token: 'current-report',
        fixes: [{ title: 'Complete argument', edit: { text: '100' } }],
        opaque: { version: 2 }
      })
      expect(test.controller.currentDiagnostics).toBe(test.controller.currentDiagnostics)
    }
  )

  it.each([true, false])(
    'does not offer retained raw results before the current code and project are checked (simpleMode=%s)',
    async (simpleMode) => {
      const source = 'onStart {\n\tstep 10\n}\n'
      const edited = source.replace('step 10', 'step')
      const previous = providedProblem(problem('Previous report'), 'before-edit')
      const current = providedProblem(problem('Current report'), 'after-edit')
      const test = setup(simpleMode, [previous], source)
      await test.settle()
      expect(test.controller.currentDiagnostics?.[0]).toBe(previous)

      let finish!: (value: Diagnostic[]) => void
      test.provideDiagnostics.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve
          })
      )
      test.edit(edited)
      expect(test.controller.currentDiagnostics).toBeNull()
      expect(test.controller.diagnostics?.[0]?.message).toBe(previous.message)
      await test.settle()
      expect(test.controller.currentDiagnostics).toBeNull()
      expect(test.controller.diagnostics?.[0]?.message).toBe(previous.message)
      const currentReport = [current]
      test.diagnostics.value = currentReport
      finish(currentReport)
      await test.settle()
      expect(test.controller.currentDiagnostics).toBe(currentReport)
      expect(test.controller.diagnostics).toEqual(simpleMode ? [] : currentReport)

      test.setOwnerSource('project writes have not caught up')
      expect(test.controller.currentDiagnostics).toBeNull()
      test.setOwnerSource(edited)
      expect(test.controller.currentDiagnostics).toBe(currentReport)

      let finishExternalChange!: (value: Diagnostic[]) => void
      test.provideDiagnostics.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishExternalChange = resolve
          })
      )
      test.changeOtherFile()
      expect(test.controller.currentDiagnostics).toBeNull()
      await test.settle()
      expect(test.controller.currentDiagnostics).toBeNull()
      const checkedExternalChange = [providedProblem(problem('Context changed'), 'after-project-change')]
      test.diagnostics.value = checkedExternalChange
      finishExternalChange(checkedExternalChange)
      await test.settle()
      expect(test.controller.currentDiagnostics).toBe(checkedExternalChange)
      test.switchDocument()
      expect(test.controller.currentDiagnostics).toBeNull()
    }
  )

  it('keeps a visible current provided diagnostic intact while excluding mapped decoration clones from quickfixes', async () => {
    const source = 'onStart {\n\tglide 100,50,1\n\tprintln unknownName\n}\n'
    const edited = source.replace('50', '')
    const baseline = providedProblem(problemAt(source, 'unknownName', 'undefined: unknownName'), 'baseline')
    const independent = providedProblem(problemAt(edited, 'unknownName', 'undefined: unknownName'), 'current')
    const local = providedProblem(problemAt(edited, ',,', "expected operand, found ','"), 'current-local')
    const report = [local, independent]
    const test = setup(true, [baseline], source)
    await test.settle()
    test.diagnostics.value = report
    test.edit(edited)
    expect(test.controller.currentDiagnostics).toBeNull()
    await test.settle()
    expect(test.controller.diagnostics).toEqual([independent])
    expect(test.controller.diagnostics?.[0]).toBe(independent)
    expect(test.controller.diagnostics?.[0].lspDiagnostic).toBe(independent.lspDiagnostic)
    expect(test.controller.currentDiagnostics).toBe(report)
    expect(test.controller.currentDiagnostics?.[1]).toBe(independent)

    test.edit(edited.replace('100,', '100,\n\t\t'))
    const displayed = test.controller.diagnostics?.find((diagnostic) => diagnostic.message === independent.message)
    expect(displayed?.range.start.line).toBe(4)
    expect(displayed).not.toBe(independent)
    expect(displayed?.lspDiagnostic).toBe(independent.lspDiagnostic)
    expect(test.controller.currentDiagnostics).toBeNull()
  })
})

describe('Simple Mode diagnostic feedback', () => {
  it.each([true, false])(
    'keeps the same feedback across statements until text blur (simpleMode=%s)',
    async (simpleMode) => {
      const source = 'onStart => {\n\tglide 100,\n\t\t200,\n\t\t1\n\tprintln unknownName\n}\n'
      const edited = source.replace('\t\t1\n', '\t\t\n')
      const independent = problemAt(source, 'unknownName', 'undefined: unknownName')
      const missingCommaPosition = positionAt(edited, edited.indexOf('unknownName'))
      const missingComma = {
        ...problemAt(edited, 'unknownName', "missing ',' in argument list"),
        range: {
          start: missingCommaPosition,
          end: { ...missingCommaPosition, column: missingCommaPosition.column + 1 }
        },
        sourceRange: { start: missingCommaPosition, end: missingCommaPosition }
      }
      const wrongArgument = problemAt(
        edited,
        'println',
        'cannot use println (type func(a ...any) (n int, err error)) as type github.com/goplus/spx/v4.Seconds in argument to glide'
      )
      const raw = [missingComma, wrongArgument]
      const test = setup(simpleMode, [independent], source)
      await test.settle()
      expect(test.controller.diagnostics).toEqual([independent])

      test.diagnostics.value = raw
      test.edit(edited)
      await test.settle()
      const duringEdit = simpleMode ? [independent] : raw
      expect(test.controller.diagnostics).toEqual(duringEdit)
      test.emit('cursor', { position: { lineNumber: 2, column: 9 } })
      expect(test.controller.diagnostics).toEqual(duringEdit)
      test.emit('cursor', { position: { lineNumber: 3, column: 3 } })
      expect(test.controller.diagnostics).toEqual(duringEdit)

      test.emit('cursor', { position: { lineNumber: 5, column: 2 } })
      expect(test.controller.diagnostics).toEqual(duringEdit)
      test.emit('blur')
      const afterBlur = simpleMode ? [...raw, independent] : raw
      expect(test.controller.diagnostics).toEqual(afterBlur)
      await test.settle()
      expect(test.controller.diagnostics).toEqual(afterBlur)

      test.setFocused(true)
      test.diagnostics.value = [independent]
      test.edit(source)
      await test.settle()
      expect(test.controller.diagnostics).toEqual([independent])
    }
  )

  it('keeps a genuinely appended argument line editable after adding a trailing comma and newline', async () => {
    const source = 'func record(values ...float64) {}\nonStart => {\n\trecord 1,\n\t\t2\n\tprintln unknownName\n}\n'
    const continued = source.replace('\t\t2\n', '\t\t2,\n\t\t\n')
    const completed = continued.replace('\t\t\n', '\t\t3\n')
    const editing = completed.replace('\t\t3\n', '\t\tnewValue\n')
    const baseline = problemAt(source, 'unknownName', 'undefined: unknownName')
    const continuedIndependent = problemAt(continued, 'unknownName', 'undefined: unknownName')
    const independent = problemAt(editing, 'unknownName', 'undefined: unknownName')
    const local = problemAt(editing, 'newValue', 'undefined: newValue')
    const test = setup(true, [baseline], source)
    await test.settle()

    test.diagnostics.value = [problemAt(continued, 'println', "missing ',' in argument list")]
    test.edit(continued)
    await test.settle()
    expect(test.controller.diagnostics).toEqual([continuedIndependent])

    test.diagnostics.value = [problemAt(completed, 'unknownName', 'undefined: unknownName')]
    test.edit(completed)
    await test.settle()
    expect(test.controller.diagnostics).toEqual([independent])
    test.diagnostics.value = [local, independent]
    test.edit(editing)
    await test.settle()
    expect(test.controller.diagnostics).toEqual([independent])
    test.emit('cursor', { position: { lineNumber: 5, column: 5 } })
    expect(test.controller.diagnostics).toEqual([independent])
    test.emit('cursor', { position: { lineNumber: 3, column: 10 } })
    expect(test.controller.diagnostics).toEqual([independent])
    test.emit('cursor', { position: { lineNumber: 6, column: 2 } })
    expect(test.controller.diagnostics).toEqual([independent])
    test.emit('blur')
    expect(test.controller.diagnostics).toEqual([local, independent])
  })

  it('does not absorb the next statement after refilling and extending the emptied last argument', async () => {
    const source = 'onStart => {\n\tglide 100,\n\t\t200,\n\t\t1\n\tprintln unknownName\n}\n'
    const empty = source.replace('\t\t1\n', '\t\t\n')
    const expression = source.replace('\t\t1\n', '\t\t1 + 2\n')
    const editing = expression.replace('1 + 2', '1 + newSeconds')
    const independent = problemAt(source, 'unknownName', 'undefined: unknownName')
    const local = problemAt(editing, 'newSeconds', 'undefined: newSeconds')
    const test = setup(true, [independent], source)
    await test.settle()

    test.diagnostics.value = [problemAt(empty, 'println', "missing ',' in argument list")]
    test.edit(empty)
    await test.settle()
    expect(test.controller.diagnostics).toEqual([independent])
    test.diagnostics.value = [independent]
    test.edit(source)
    await test.settle()
    expect(test.controller.diagnostics).toEqual([independent])
    test.edit(expression)
    await test.settle()
    expect(test.controller.diagnostics).toEqual([independent])

    test.diagnostics.value = [local, independent]
    test.edit(editing)
    await test.settle()
    expect(test.controller.diagnostics).toEqual([independent])
    test.emit('cursor', { position: { lineNumber: 4, column: 8 } })
    expect(test.controller.diagnostics).toEqual([independent])
    test.emit('cursor', { position: { lineNumber: 5, column: 2 } })
    expect(test.controller.diagnostics).toEqual([independent])
    test.emit('blur')
    expect(test.controller.diagnostics).toEqual([local, independent])
  })

  it('keeps deferring after a clean report and a later edit in the same batch', async () => {
    const source = 'func seconds() float64 { return 1 }\nonStart => {\n\tglide 100,\n\t\t200,\n\t\t1\n\tseconds()\n}\n'
    const empty = source.replace('\t\t1\n', '\t\t\n')
    const faulty = empty.replace('glide 100,', 'glide "wrong",')
    const local = problemAt(faulty, '"wrong"', 'cannot use "wrong" as type float64 in argument to glide')
    const test = setup(true, [], source)
    await test.settle()

    // With the last value removed, seconds() can supply the third argument without a diagnostic.
    test.edit(empty)
    await test.settle()
    expect(test.controller.diagnostics).toEqual([])
    test.diagnostics.value = [local]
    test.edit(faulty)
    await test.settle()
    expect(test.provideDiagnostics).toHaveBeenCalledTimes(3)
    expect(test.controller.diagnostics).toEqual([])
    test.emit('cursor', { position: { lineNumber: 6, column: 2 } })
    expect(test.controller.diagnostics).toEqual([])
    test.emit('blur')
    expect(test.controller.diagnostics).toEqual([local])
  })

  it('keeps a newly typed call deferred as its callee grows and required arguments are entered', async () => {
    const source = 'func four(a, b, c, d float64) {}\nonStart {\n\t\n}\n'
    const test = setup(true, [], source)
    await test.settle()
    let lastDiagnostic!: Diagnostic
    for (const text of ['f', 'fo', 'fou', 'four', 'four 1', 'four 1,2', 'four 1,2,3']) {
      const edited = source.replace('\t\n', `\t${text}\n`)
      const offset = edited.indexOf('\n\t') + 2
      lastDiagnostic = problemAtOffset(
        edited,
        offset,
        text.length < 4 ? `undefined: ${text}` : 'not enough arguments in call to four',
        Math.min(text.length, 4)
      )
      test.diagnostics.value = [lastDiagnostic]
      test.edit(edited)
      await test.settle()
      expect(test.controller.diagnostics, `typing ${text}`).toEqual([])
    }
    test.emit('cursor', { position: { lineNumber: 4, column: 2 } })
    expect(test.controller.diagnostics).toEqual([])
    test.emit('blur')
    expect(test.controller.diagnostics).toEqual([lastDiagnostic])
    test.diagnostics.value = []
    test.setFocused(true)
    test.edit(source.replace('\t\n', '\tfour 1,2,3,4\n'))
    await test.settle()
    expect(test.controller.diagnostics).toEqual([])
  })

  it('maps an accepted report through a later newline edit before the next check finishes', async () => {
    const source = 'onStart {\n\tglide 100,50,1\n\tprintln unknownName\n}\n'
    const longer = source.replace('50', '"a long string"')
    const multiline = longer.replace('100,', '100,\n\t\t')
    const baseline = problemAt(source, 'unknownName', 'undefined: unknownName')
    const local = problemAt(longer, '"a long string"', 'cannot use string as float64')
    const independent = problemAt(longer, 'unknownName', 'undefined: unknownName')
    const runtime = problemAt(longer, 'glide', 'previous execution failed', { origin: 'runtime' })
    const test = setup(true, [baseline], source)
    await test.settle()
    test.diagnostics.value = [local, independent, runtime]
    test.edit(longer)
    await test.settle()
    expect(test.controller.diagnostics).toEqual([independent, runtime])

    let finish!: (value: Diagnostic[]) => void
    test.provideDiagnostics.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        })
    )
    test.edit(multiline)
    const mappedLocal = problemAt(multiline, '"a long string"', 'cannot use string as float64')
    const mappedIndependent = problemAt(multiline, 'unknownName', 'undefined: unknownName')
    expect(test.provideDiagnostics).toHaveBeenCalledTimes(2)
    expect(test.controller.diagnostics).toEqual([mappedIndependent])
    expect(test.controller.diagnostics?.[0].range.start.line).toBe(4)

    test.controller.reveal()
    expect(test.controller.diagnostics).toEqual([mappedIndependent])
    finish([mappedLocal, mappedIndependent])
    await nextTick()
    await Promise.resolve()
    await nextTick()
    expect(test.controller.diagnostics).toEqual([mappedLocal, mappedIndependent])
  })

  it('defers an empty middle argument of a four-parameter custom call without changing its declaration', async () => {
    const source = 'func travel(a, b, c, d float64) {}\nonStart {\n\ttravel 100, 1, 90, 2\n}\n'
    const offset = source.indexOf('90')
    const edited = source.slice(0, offset) + source.slice(offset + 2)
    const diagnostic = problemAtOffset(edited, offset, "expected operand, found ','")
    const test = setup(true, [], source)
    await test.settle()
    test.diagnostics.value = [diagnostic]
    test.edit(edited)
    await test.settle()
    expect(test.controller.diagnostics).toEqual([])
    expect(test.provideDiagnostics).toHaveBeenCalledTimes(2)
    test.emit('cursor', { position: { lineNumber: 4, column: 2 } })
    expect(test.controller.diagnostics).toEqual([])
    test.emit('blur')
    expect(test.controller.diagnostics).toEqual([diagnostic])
  })

  it('defers a missing last required argument after editing a custom function call', async () => {
    const source = 'func travel(a, b, c, d float64) {}\nonStart {\n\ttravel 100, 1, 90, 2\n}\n'
    const edited = source.replace('90, 2', '90')
    const diagnostic = problemAt(edited, 'travel 100', 'not enough arguments in call to travel')
    const test = setup(true, [], source)
    await test.settle()
    test.diagnostics.value = [diagnostic]
    test.edit(edited)
    await test.settle()
    expect(test.controller.diagnostics).toEqual([])
    test.controller.reveal()
    expect(test.controller.diagnostics).toEqual([diagnostic])
  })

  it.each([
    ['100', ',50,1'],
    ['50', '100,,1'],
    ['1', '100,50,']
  ])('handles an empty %s argument in a three-argument glide call', async (removed, arguments_) => {
    const source = 'onStart {\n\tglide 100,50,1\n}\n'
    const edited = `onStart {\n\tglide ${arguments_}\n}\n`
    const offset = removed === '1' ? edited.indexOf('\n', edited.indexOf('glide')) : edited.indexOf(',,') + 1
    const diagnostic = problemAtOffset(
      edited,
      removed === '100' ? edited.indexOf(',50') : offset,
      removed === '1' ? "expected operand, found '}'" : "expected operand, found ','",
      removed === '1' ? 0 : 1
    )
    const test = setup(true, [], source)
    await test.settle()
    test.diagnostics.value = [diagnostic]
    test.edit(edited)
    await test.settle()
    expect(test.controller.diagnostics).toEqual([])
    test.emit('blur')
    expect(test.controller.diagnostics).toEqual([diagnostic])
  })

  it.each([
    ['bare', 'onStart {\n\tglide 100,\n\t\t50,\n\t\t1\n}\n', 2, 4, 5],
    ['parenthesized', 'onStart {\n\tglide(\n\t\t100,\n\t\t50,\n\t\t1,\n\t)\n}\n', 3, 5, 7]
  ] as const)(
    'keeps a %s multiline call deferred while the cursor moves inside the editor',
    async (_, source, firstLine, lastLine, outsideLine) => {
      const offset = source.indexOf('50')
      const edited = source.slice(0, offset) + source.slice(offset + 2)
      const diagnostic = problemAtOffset(edited, offset, "expected operand, found ','")
      const test = setup(true, [], source)
      await test.settle()
      test.diagnostics.value = [diagnostic]
      test.edit(edited)
      await test.settle()
      expect(test.controller.diagnostics).toEqual([])
      test.emit('cursor', { position: { lineNumber: firstLine, column: 4 } })
      expect(test.controller.diagnostics).toEqual([])
      test.emit('cursor', { position: { lineNumber: lastLine, column: 4 } })
      expect(test.controller.diagnostics).toEqual([])
      test.emit('cursor', { position: { lineNumber: outsideLine, column: 2 } })
      expect(test.controller.diagnostics).toEqual([])
      test.emit('blur')
      expect(test.controller.diagnostics).toEqual([diagnostic])
    }
  )

  it('tracks a legitimate newline inserted between arguments instead of treating it as leaving the statement', async () => {
    const source = 'onStart {\n\tglide 100,50,1\n}\n'
    const multiline = source.replace('100,50', '100,\n\t\t50')
    const test = setup(true, [], source)
    await test.settle()
    test.edit(multiline)
    await test.settle()
    const edited = multiline.replace('50', '')
    const diagnostic = problemAtOffset(edited, multiline.indexOf('50'), "expected operand, found ','")
    test.diagnostics.value = [diagnostic]
    test.edit(edited)
    await test.settle()
    expect(test.controller.diagnostics).toEqual([])
    test.emit('cursor', { position: { lineNumber: 2, column: 10 } })
    expect(test.controller.diagnostics).toEqual([])
    test.emit('blur')
    expect(test.controller.diagnostics).toEqual([diagnostic])
  })

  it('defers new errors anywhere in the file and preserves an untouched old error during syntax recovery', async () => {
    const source = 'onStart {\n\tglide 100,50,1\n\tprintln unknownName\n\tprintln freshName\n}\nprintln afterBlock\n'
    const offset = source.indexOf('50')
    const edited = source.slice(0, offset) + source.slice(offset + 2)
    const baseline = problemAt(source, 'unknownName', 'undefined: unknownName')
    const anchor = problemAtOffset(edited, offset, "expected operand, found ','")
    const cascade = problemAt(edited, 'println freshName', "expected ';', found println")
    const closing = problemAt(edited, '}', "expected operand, found '}'")
    const semantic = problemAt(edited, 'freshName', 'cannot use freshName as int')
    const outside = problemAt(edited, 'afterBlock', "expected statement, found 'IDENT'")
    const independent = problemAt(edited, 'unknownName', 'undefined: unknownName')
    const test = setup(true, [baseline], source)
    await test.settle()
    test.diagnostics.value = [anchor, cascade, closing, semantic, outside]
    test.edit(edited)
    await test.settle()
    expect(test.controller.diagnostics).toEqual([independent])
    test.emit('cursor', { position: { lineNumber: 4, column: 5 } })
    expect(test.controller.diagnostics).toEqual([independent])
    test.emit('blur')
    expect(test.controller.diagnostics).toEqual([anchor, cascade, closing, semantic, outside, independent])
    await test.settle()
    expect(test.controller.diagnostics).toEqual([anchor, cascade, closing, semantic, outside, independent])
  })

  it('uses the original source range for a zero-width local error whose rendered range extends to the next statement', async () => {
    const source = 'onStart {\n\tglide 100,50,1\n\tprintln "done"\n}\n'
    const edited = source.replace('50', '')
    const offset = source.indexOf('50')
    const diagnostic = {
      ...problemAt(edited, 'println', "expected operand, found ','"),
      sourceRange: { start: positionAt(edited, offset), end: positionAt(edited, offset) }
    }
    const test = setup(true, [], source)
    await test.settle()
    test.diagnostics.value = [diagnostic]
    test.edit(edited)
    await test.settle()
    expect(test.controller.diagnostics).toEqual([])
    test.emit('blur')
    expect(test.controller.diagnostics).toEqual([diagnostic])
  })

  it('does not revive an obsolete independent error after a clean report and a later syntax edit', async () => {
    const source = 'onStart {\n\tglide 100,50,1\n\tprintln unknownName\n}\n'
    const edited = source.replace('50', '')
    const offset = source.indexOf('50')
    const baseline = problemAt(source, 'unknownName', 'undefined: unknownName')
    const anchor = problemAtOffset(edited, offset, "expected operand, found ','")
    const test = setup(true, [baseline], source)
    await test.settle()
    test.diagnostics.value = [anchor]
    test.edit(edited)
    await test.settle()
    expect(test.controller.diagnostics?.map((item) => item.message)).toEqual(['undefined: unknownName'])
    test.diagnostics.value = []
    test.edit(source)
    await test.settle()
    expect(test.controller.diagnostics).toEqual([])
    test.diagnostics.value = [anchor]
    test.edit(edited)
    await test.settle()
    expect(test.controller.diagnostics).toEqual([])
    test.emit('blur')
    expect(test.controller.diagnostics).toEqual([anchor])
  })

  it('keeps checking while focus remains, including after cursor movement, hover changes and a pause', async () => {
    const test = setup()
    await test.settle()
    test.diagnostics.value = [problem()]
    test.edit()
    await test.settle()
    expect(test.provideDiagnostics).toHaveBeenCalledTimes(2)
    expect(test.controller.diagnostics).toEqual([])
    test.emit('cursor', { position: { lineNumber: 2, column: 4 } })
    expect(test.controller.diagnostics).toEqual([])
    test.emit('cursor', { position: { lineNumber: 3, column: 1 } })
    test.emit('mouseLeave')
    test.emit('scroll')
    await vi.advanceTimersByTimeAsync(10_000)
    expect(test.controller.diagnostics).toEqual([])
    test.emit('blur')
    expect(test.controller.diagnostics).toEqual([problem()])
  })

  it('releases the batch on an outside control click even if code text never blurs', async () => {
    const test = setup()
    const fixture = document.body.appendChild(document.createElement('section'))
    const outsideButton = document.createElement('button')
    fixture.append(test.codeInput, outsideButton)

    try {
      await test.settle()
      const missing = problem()
      test.diagnostics.value = [missing]
      test.edit()
      await test.settle()

      test.codeInput.click()
      expect(test.controller.diagnostics).toEqual([])

      outsideButton.click()
      expect(test.controller.diagnostics).toEqual([missing])
    } finally {
      fixture.remove()
    }
  })

  it('keeps a paste in the focused batch and reveals its current errors on blur', async () => {
    const test = setup()
    await test.settle()
    test.diagnostics.value = [problem()]
    test.edit()
    await test.settle()
    expect(test.controller.diagnostics).toEqual([])
    test.emit('paste')
    expect(test.controller.diagnostics).toEqual([])
    test.emit('blur')
    expect(test.controller.diagnostics).toEqual([problem()])
  })

  it('reveals before an explicit check and clears corrected diagnostics', async () => {
    const test = setup()
    await test.settle()
    test.diagnostics.value = [problem()]
    test.edit()
    await test.settle()
    test.controller.reveal()
    expect(test.controller.diagnostics).toEqual([problem()])
    test.diagnostics.value = []
    test.edit('onStart {\n\tstep 20\n}\n')
    await test.settle()
    expect(test.controller.diagnostics).toEqual([])
  })

  it('continues deferring new errors through repeated edits until focus leaves', async () => {
    const test = setup()
    await test.settle()
    test.diagnostics.value = [problem()]
    test.edit()
    await test.settle()
    test.diagnostics.value = [problem('Incomplete expression')]
    test.edit('onStart {\n\tstep -\n}\n')
    await test.settle()
    expect(test.controller.diagnostics).toEqual([])
    expect(test.provideDiagnostics).toHaveBeenCalledTimes(3)
    test.emit('blur')
    expect(test.controller.diagnostics).toEqual([problem('Incomplete expression')])
  })

  it('keeps the batch when another project file changes while the text still has focus', async () => {
    const test = setup()
    await test.settle()
    test.diagnostics.value = [problem()]
    test.edit()
    await test.settle()
    expect(test.controller.diagnostics).toEqual([])
    test.changeOtherFile()
    await nextTick()
    expect(test.controller.diagnostics).toEqual([])
    test.diagnostics.value = [problem('Argument type changed externally')]
    await test.settle()
    expect(test.controller.diagnostics).toEqual([])
    test.emit('blur')
    expect(test.controller.diagnostics).toEqual([problem('Argument type changed externally')])
  })

  it('retains existing errors, warnings, runtime failures and unknown origins', async () => {
    const existing = problem('Existing elsewhere', 1)
    const test = setup(true, [existing])
    await test.settle()
    const warning = { ...problem('Warning'), severity: DiagnosticSeverity.Warning }
    const runtime = problem('Runtime failure', 2, 'runtime')
    const unknown = problem('Unknown source', 2, null)
    const spanning = {
      ...problem('Spanning error'),
      range: { start: { line: 1, column: 1 }, end: { line: 3, column: 1 } }
    }
    test.diagnostics.value = [existing, problem(), warning, runtime, unknown, spanning]
    test.edit()
    await test.settle()
    expect(test.controller.diagnostics).toEqual([existing, warning, runtime, unknown])
    test.emit('blur')
    expect(test.controller.diagnostics).toEqual([existing, problem(), warning, runtime, unknown, spanning])
  })

  it('removes a fixed error and defers a different error on the same line', async () => {
    const test = setup(true, [problem('Existing on this line')])
    await test.settle()
    test.diagnostics.value = [problem('A different error on the same line')]
    test.edit()
    await test.settle()
    expect(test.controller.diagnostics).toEqual([])
    test.emit('blur')
    expect(test.controller.diagnostics).toEqual(test.diagnostics.value)
  })

  it('removes a repaired old error as soon as the new check confirms it, even when its highlighted text did not change', async () => {
    const source = 'println missingName\nstep 100\n'
    const definition = 'missingName := 1\n'
    const fixed = definition + source.replace('step 100', 'step')
    const otherError = problemAt(fixed, 'step', 'Missing step argument')
    const test = setup(true, [problemAt(source, 'missingName', 'undefined: missingName')], source)
    await test.settle()

    test.diagnostics.value = [otherError]
    test.edit(fixed, {
      changes: [
        { rangeOffset: source.indexOf(' 100'), rangeLength: 4, text: '' },
        { rangeOffset: 0, rangeLength: 0, text: definition }
      ]
    })
    expect(test.controller.diagnostics?.map((d) => d.range.start.line)).toEqual([2])
    await test.settle()
    expect(test.controller.currentDiagnostics).toEqual([otherError])
    expect(test.controller.diagnostics).toEqual([])
    test.emit('blur')
    expect(test.controller.diagnostics).toEqual([otherError])
  })

  it('never shows a formerly deferred error when blur precedes the check of its repair', async () => {
    const source = 'onStart {\n\tstep 10\n}\n'
    const test = setup(true, [], source)
    await test.settle()
    test.diagnostics.value = [problem()]
    test.edit()
    await test.settle()
    expect(test.controller.currentDiagnostics).toEqual([problem()])
    expect(test.controller.diagnostics).toEqual([])

    let finish!: (value: Diagnostic[]) => void
    test.provideDiagnostics.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        })
    )
    test.edit(source)
    test.emit('blur')
    expect(test.controller.currentDiagnostics).toBeNull()
    expect(test.controller.diagnostics).toEqual([])
    finish([])
    await nextTick()
    await Promise.resolve()
    await nextTick()
    expect(test.controller.currentDiagnostics).toEqual([])
    expect(test.controller.diagnostics).toEqual([])
  })

  it('defers while focused even when the initial check had not completed before typing', async () => {
    const test = setup()
    test.diagnostics.value = [problem()]
    test.edit()
    await test.settle()
    expect(test.controller.diagnostics).toEqual([])
    test.emit('blur')
    expect(test.controller.diagnostics).toEqual([problem()])
  })

  it('leaves Normal Mode diagnostics and event handling unchanged', async () => {
    const test = setup(false)
    await test.settle()
    test.diagnostics.value = [problem()]
    test.edit()
    await test.settle()
    expect(test.controller.currentDiagnostics).toEqual([problem()])
    expect(test.controller.diagnostics).toEqual([problem()])
    test.emit('blur')
    expect(test.provideDiagnostics).toHaveBeenCalledTimes(2)
  })

  it.each([{ isUndoing: true }, { isRedoing: true }])(
    'keeps undo and redo in the focused batch (%j)',
    async (overrides) => {
      const test = setup()
      await test.settle()
      test.diagnostics.value = [problem()]
      test.edit('onStart {\n\tstep\n}\n', overrides)
      await test.settle()
      expect(test.controller.diagnostics).toEqual([])
      test.emit('blur')
      expect(test.controller.diagnostics).toEqual([problem()])
    }
  )

  it.each([true, false])('checks a model reset or an unfocused edit immediately (reset=%s)', async (isFlush) => {
    const test = setup()
    await test.settle()
    test.setFocused(isFlush)
    test.diagnostics.value = [problem()]
    test.edit('onStart {\n\tstep\n}\n', { isFlush })
    await test.settle()
    expect(test.controller.diagnostics).toEqual([problem()])
  })

  it('keeps argument editing in the same call deferred through an IME composition', async () => {
    const test = setup()
    await test.settle()
    test.emit('compositionStart')
    test.diagnostics.value = [problem()]
    test.edit()
    await test.settle()
    expect(test.controller.diagnostics).toEqual([])
    test.emit('compositionEnd')
    await test.settle()
    expect(test.controller.diagnostics).toEqual([])
    test.emit('blur')
    expect(test.controller.diagnostics).toEqual([problem()])
  })

  it('does not publish an older request after another edit, even before the debounce fires', async () => {
    const test = setup()
    await test.settle()
    let finish!: (value: Diagnostic[]) => void
    test.provideDiagnostics.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        })
    )
    test.edit('onStart {\n\tstep 20\n}\n', { isFlush: true })
    await test.settle()
    test.edit('onStart {\n\tstep 30\n}\n', { isFlush: true })
    finish([problem('Stale response')])
    await nextTick()
    await Promise.resolve()
    await nextTick()
    expect(test.controller.diagnostics).toEqual([])
    test.diagnostics.value = [problem('Current response')]
    await test.settle()
    expect(test.controller.diagnostics).toEqual([problem('Current response')])
  })

  it('discards a pending old document response and never applies its deferral to another document', async () => {
    const test = setup()
    await test.settle()
    let finish!: (value: Diagnostic[]) => void
    test.provideDiagnostics.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        })
    )
    test.edit()
    await test.settle()
    test.switchDocument()
    finish([problem('Old document')])
    await nextTick()
    await Promise.resolve()
    expect(test.controller.diagnostics).toBeNull()
    test.diagnostics.value = [problem('New document')]
    await test.settle()
    expect(test.controller.diagnostics).toEqual([problem('New document')])
  })

  it('discards a result from a replaced provider before the next debounced request', async () => {
    const test = setup()
    await test.settle()
    let finish!: (value: Diagnostic[]) => void
    test.provideDiagnostics.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        })
    )
    test.controller.reveal()
    const replacement = test.replaceProvider([problem('New provider')])
    finish([problem('Old provider')])
    await nextTick()
    await Promise.resolve()
    await nextTick()
    expect(test.controller.diagnostics).toEqual([])
    await test.settle()
    expect(replacement).toHaveBeenCalledOnce()
    expect(test.controller.diagnostics).toEqual([problem('New provider')])
  })

  it('waits for the project code to match the model before accepting a baseline', async () => {
    const test = setup()
    test.setOwnerSource('old project code')
    await test.settle()
    expect(test.provideDiagnostics).not.toHaveBeenCalled()
    test.diagnostics.value = [problem()]
    test.edit()
    await test.settle()
    expect(test.controller.currentDiagnostics).toEqual([problem()])
    expect(test.controller.diagnostics).toEqual([])
    test.emit('blur')
    expect(test.controller.diagnostics).toEqual([problem()])
  })

  it('keeps deferring a new error after changing the command name with focus intact', async () => {
    const test = setup()
    await test.settle()
    const source = 'onStart {\n\tturn\n}\n'
    const diagnostic = problemAt(source, 'turn', 'not enough arguments in call to turn')
    test.diagnostics.value = [diagnostic]
    test.edit(source)
    await test.settle()
    expect(test.controller.diagnostics).toEqual([])
    test.emit('blur')
    expect(test.controller.diagnostics).toEqual([diagnostic])
  })

  it('waits for the current source when edit offsets cannot remap the previous decorations', async () => {
    const source = 'onStart {\n\tstep 10\n}\n'
    const test = setup(true, [], source)
    await test.settle()
    const edited = source.replace('10', '')
    const diagnostic = problemAt(edited, 'step', 'not enough arguments in call to step')
    test.diagnostics.value = [diagnostic]
    test.edit(edited, {
      changes: [
        {
          range: { startLineNumber: 2, startColumn: 7, endLineNumber: 2, endColumn: 8 },
          rangeOffset: source.indexOf('10'),
          rangeLength: 1,
          text: ''
        }
      ]
    })
    await test.settle()
    expect(test.controller.diagnostics).toEqual([])
    test.emit('blur')
    expect(test.controller.diagnostics).toEqual([diagnostic])
  })
})
