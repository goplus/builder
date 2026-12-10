// @vitest-environment node

import { afterEach, describe, expect, it, vi } from 'vitest'
import type * as lsp from 'vscode-languageserver-protocol'
import { startWorker } from '@/components/xgo-code-editor/lsp/test'
import type { xgoGetInputSlots, xgoGetProperties } from '@/components/xgo-code-editor/lsp/spxls/commands'
import { spxClassFramework, spxSupportedDirectImports } from './class-framework'

const startSpxWorker = (sources: Record<string, string>) =>
  startWorker(sources, { classFramework: spxClassFramework, supportedDirectImports: spxSupportedDirectImports })

describe('SPX language server Worker', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('merges class var declarations through a literal code action', async () => {
    const sources = { 'main.spx': 'var score int\nvar speed int\n', 'assets/index.json': '{}' }
    const { request, setFiles } = await startSpxWorker(sources)
    const { items } = await request<lsp.WorkspaceDiagnosticReport>('workspace/diagnostic', { previousResultIds: [] })
    const report = items.find((item) => item.uri === 'file:///main.spx')
    if (report?.kind !== 'full') throw new Error('Expected diagnostics for main.spx')
    expect(report.items).toHaveLength(1)
    const params = {
      textDocument: { uri: 'file:///main.spx' },
      range: { start: { line: 1, character: 0 }, end: { line: 1, character: 0 } },
      context: { diagnostics: report.items, only: ['quickfix'] }
    }
    const actions = await request<lsp.CodeAction[]>('textDocument/codeAction', params)
    expect(actions).toHaveLength(1)
    expect(actions[0]).toMatchObject({
      title: 'Merge top-level var declarations',
      kind: 'quickfix.xgo.mergeVarDeclarations'
    })
    expect(actions[0].diagnostics).toEqual(report.items)
    const changes = actions[0].edit?.changes?.['file:///main.spx']
    expect(changes).toHaveLength(2)
    expect(changes?.[0].newText).toContain('score int')
    expect(changes?.[0].newText).toContain('speed int')
    setFiles({ ...sources, 'main.spx': changes![0].newText })
    expect(await request('textDocument/codeAction', params)).toBeNull()
    const diagnostics = await request<lsp.WorkspaceDiagnosticReport>('workspace/diagnostic', { previousResultIds: [] })
    expect(diagnostics.items).toContainEqual(expect.objectContaining({ uri: 'file:///main.spx', items: [] }))
  })

  it('excludes marked Stage properties from recommendations while keeping them available for existing uses', async () => {
    const { command } = await startSpxWorker({
      'main.spx': `var (
    //xgols:notRecommended
    internalScore int
    score int
    //xgols:notrecommended
    legacyScore int
)
//xgols:notRecommended
func InternalValue() int { return 1 }
`,
      'assets/index.json': '{}'
    })
    const target = 'Game'
    const allProperties = await command<xgoGetProperties.Result>('xgo.getProperties', { target })
    expect(allProperties.map(({ name }) => name)).toEqual(
      expect.arrayContaining(['internalScore', 'internalValue', 'score'])
    )
    const recommended = await command<xgoGetProperties.Result>('xgo.getProperties', {
      target,
      excludeNotRecommended: true
    })
    const names = recommended.map(({ name }) => name)
    expect(names).toEqual(expect.arrayContaining(['score', 'legacyScore']))
    expect(names).not.toContain('internalScore')
    expect(names).not.toContain('internalValue')
  })

  it('analyzes stage and sprite code with the SDK, engine, math, and AI packages', async () => {
    const { request, command } = await startSpxWorker({
      'main.spx': `import engine "github.com/goplus/spx/v4/pkg/spx/pkg/engine"
var (
    score int
    list List
    bot ai.Player
)
println abs(-1), engine.TimeSinceGameStarted()
bot.setRole "helper"
`,
      'Cat.spx': 'var health int\nprintln score\n',
      'assets/index.json': '{}',
      'assets/sprites/Cat/index.json': '{}'
    })
    const diagnostics = await request<lsp.WorkspaceDiagnosticReport>('workspace/diagnostic', { previousResultIds: [] })
    expect(diagnostics.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ uri: 'file:///main.spx', kind: 'full', items: [] }),
        expect.objectContaining({ uri: 'file:///Cat.spx', kind: 'full', items: [] })
      ])
    )
    const stage = await command<xgoGetProperties.Result>('xgo.getProperties', { target: 'Game' })
    expect(stage).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'score', type: 'int', kind: 'field' }),
        expect.objectContaining({ name: 'list', type: 'List', kind: 'field' })
      ])
    )
    const sprite = await command<xgoGetProperties.Result>('xgo.getProperties', { target: 'Cat' })
    expect(sprite).toContainEqual(
      expect.objectContaining({
        name: 'xpos',
        definition: { package: 'github.com/goplus/spx/v4', name: 'Sprite.xpos' }
      })
    )
    const completion = await request<lsp.CompletionList | lsp.CompletionItem[]>('textDocument/completion', {
      textDocument: { uri: 'file:///main.spx' },
      position: { line: 7, character: 4 }
    })
    const items = Array.isArray(completion) ? completion : completion.items
    expect(items).toContainEqual(expect.objectContaining({ label: 'setRole' }))
  })

  it('diagnoses runtime-unsupported imports and keeps editor assistance', async () => {
    const textDocument = { uri: 'file:///main.spx' }
    const source = [
      'import (',
      '    "net/http"',
      '    browser "syscall/js"',
      '    "fmt"',
      ')',
      'var bot ai.Player',
      'bot.setRole "helper"',
      'fmt.Println("hello")',
      'println http.MethodGet, browser.Global()'
    ].join('\n')
    const { request, setFiles } = await startSpxWorker({ 'main.spx': source, 'assets/index.json': '{}' })
    const diagnostics = async () => {
      const report = await request<lsp.WorkspaceDiagnosticReport>('workspace/diagnostic', { previousResultIds: [] })
      const stage = report.items.find((item) => item.uri === textDocument.uri)
      if (stage?.kind !== 'full') throw new Error('Expected diagnostics for main.spx')
      return stage.items
    }
    const completion = async (line: number, character: number) => {
      const result = await request<lsp.CompletionList | lsp.CompletionItem[] | null>('textDocument/completion', {
        textDocument,
        position: { line, character }
      })
      return (Array.isArray(result) ? result : result?.items ?? []).map(({ label }) => label)
    }
    const hover = (line: number, character: number) =>
      request<lsp.Hover | null>('textDocument/hover', { textDocument, position: { line, character } })

    expect(await diagnostics()).toEqual([
      expect.objectContaining({
        severity: 1,
        range: { start: { line: 1, character: 4 }, end: { line: 1, character: 14 } },
        message: 'import "net/http" is not supported in this environment'
      }),
      expect.objectContaining({
        severity: 1,
        range: { start: { line: 2, character: 12 }, end: { line: 2, character: 24 } },
        message: 'import "syscall/js" is not supported in this environment'
      })
    ])
    expect(await completion(8, 'println http.'.length)).toContain('MethodGet')
    expect(await completion(8, 'println http.MethodGet, browser.'.length)).toContain('global')
    expect(JSON.stringify(await hover(8, 'println http.Met'.length))).toContain('const MethodGet')
    expect(JSON.stringify(await hover(8, 'println http.MethodGet, browser.Glo'.length))).toContain(
      'func global() browser.Value'
    )
    expect(await completion(6, 4)).toContain('setRole')
    expect(JSON.stringify(await hover(5, 13))).toContain('type Player')
    expect(await completion(7, 4)).toContain('println')

    setFiles({ 'main.spx': 'import "ne\n' })
    const imports = await completion(0, 'import "ne'.length)
    expect(imports).toEqual(expect.arrayContaining(['net/netip', 'net/url']))
    expect(imports).not.toContain('net/http')
    expect(imports).not.toContain('syscall/js')

    setFiles({
      'main.spx': 'import "fmt"\nvar bot ai.Player\nbot.setRole "helper"\nfmt.Println("hello")\n',
      'assets/index.json': '{}'
    })
    expect(await diagnostics()).toEqual([])
  })

  it('resolves and renames resources and keeps analysis stable after formatting', async () => {
    const sources = {
      'main.spx': 'play "beep"\n',
      'Cat.spx': 'setCostume "idle/front"\nturn 90\n',
      'assets/index.json': '{}',
      'assets/sounds/beep/index.json': '{}',
      'assets/sounds/taken/index.json': '{}',
      'assets/sprites/Cat/index.json': '{"costumes":[{"name":"idle/front"}]}'
    }
    const { request, command, setFiles } = await startSpxWorker(sources)
    const textDocument = { uri: 'file:///Cat.spx' }
    const links = await request<lsp.DocumentLink[]>('textDocument/documentLink', { textDocument })
    expect(links).toContainEqual(
      expect.objectContaining({ target: 'spx://resources/sprites/Cat/costumes/idle%2Ffront' })
    )
    const slots = await command<xgoGetInputSlots.Result>('xgo.getInputSlots', { textDocument })
    expect(slots).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          accept: { type: 'spx-resource-name', resourceContext: 'spx://resources/sprites/Cat/costumes' }
        }),
        expect.objectContaining({ accept: { type: 'spx-direction' } })
      ])
    )
    const resource = { uri: 'spx://resources/sounds/beep' }
    const edit = await command<lsp.WorkspaceEdit>('xgo.renameResources', { resource, newName: 'chime' })
    expect(edit.changes?.['file:///main.spx']).toEqual([
      { range: { start: { line: 0, character: 6 }, end: { line: 0, character: 10 } }, newText: 'chime' }
    ])
    await expect(command('xgo.renameResources', { resource, newName: 'taken' })).rejects.toThrow('already exists')
    await request('textDocument/formatting', { textDocument, options: { tabSize: 4, insertSpaces: false } })
    expect(await request('textDocument/documentLink', { textDocument })).toEqual(links)
    setFiles({ ...sources, 'assets/sprites/Cat/index.json': '{}' })
    const updated = await request<lsp.DocumentLink[]>('textDocument/documentLink', { textDocument })
    expect(updated).not.toContainEqual(
      expect.objectContaining({ target: 'spx://resources/sprites/Cat/costumes/idle%2Ffront' })
    )
  })

  it('refreshes provider files and notifies all monitor targets affected by a property rename', async () => {
    const sources = {
      'main.spx': 'var score int\n',
      'Cat.spx': 'println score\n',
      'assets/index.json': '{}',
      'assets/sprites/Cat/index.json': '{}'
    }
    const { request, command, setFiles, propertyRenames } = await startSpxWorker(sources)
    await command('xgo.getProperties', { target: 'Game' })
    setFiles({ ...sources, 'main.spx': 'var score string\n' })
    const updated = await command<xgoGetProperties.Result>('xgo.getProperties', { target: 'Game' })
    expect(updated).toContainEqual(expect.objectContaining({ name: 'score', type: 'string' }))
    const edit = await request<lsp.WorkspaceEdit>('textDocument/rename', {
      textDocument: { uri: 'file:///main.spx' },
      position: { line: 0, character: 5 },
      newName: 'points'
    })
    expect(Object.keys(edit.changes ?? {}).sort()).toEqual(['file:///Cat.spx', 'file:///main.spx'])
    expect(propertyRenames).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ target: 'Game', oldName: 'score', newName: 'points' }),
        expect.objectContaining({ target: 'Cat', oldName: 'score', newName: 'points' })
      ])
    )
    setFiles({ 'main.spx': 'var points string\n', 'assets/index.json': '{}' })
    await expect(command('xgo.getProperties', { target: 'Cat' })).rejects.toThrow('not found')
  })
})
