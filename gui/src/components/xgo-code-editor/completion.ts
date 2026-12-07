/**
 * @desc ICompletionProvider interface + CompletionProvider default implementation.
 * Uses ILSPClient and DocumentBase.
 */

import * as lsp from 'vscode-languageserver-protocol'
import type { BaseContext, DefinitionDocumentationString, Position } from './common'
import type { DefinitionIdentifier } from './definition-id'
import { DefinitionKind, fromLSPTextEdit, makeAdvancedMarkdownString, toLSPPosition, type TextEdit } from './common'
import type { ILSPClient, LSPCompletionList } from './lsp/types'
import type { IDocumentBase } from './document-base'

export { DefinitionKind as CompletionItemKind }

export enum InsertTextFormat {
  PlainText,
  Snippet
}

export type CompletionItem = {
  /** Definition backing this item, if the language server supplied one. */
  definition: DefinitionIdentifier | null
  label: string
  kind: DefinitionKind
  filterSortText: string
  insertText: string
  insertTextFormat: InsertTextFormat
  textEdit: TextEdit | null
  documentation: DefinitionDocumentationString | null
  /** Load the selected item's server documentation on demand. */
  resolveDocumentation: ((signal: AbortSignal) => Promise<DefinitionDocumentationString | null>) | null
}

export type CompletionList = {
  items: CompletionItem[]
  isIncomplete: boolean
}

export type CompletionContext = BaseContext

export interface ICompletionProvider {
  provideCompletion(ctx: CompletionContext, position: Position): Promise<CompletionList>
}

export class CompletionProvider implements ICompletionProvider {
  constructor(
    private lspClient: ILSPClient,
    private documentBase: IDocumentBase
  ) {}

  private getCompletionItemKind(kind: lsp.CompletionItemKind | undefined): DefinitionKind {
    switch (kind) {
      case lsp.CompletionItemKind.Method:
      case lsp.CompletionItemKind.Function:
      case lsp.CompletionItemKind.Constructor:
        return DefinitionKind.Function
      case lsp.CompletionItemKind.Field:
      case lsp.CompletionItemKind.Variable:
      case lsp.CompletionItemKind.Property:
        return DefinitionKind.Variable
      case lsp.CompletionItemKind.Interface:
      case lsp.CompletionItemKind.Enum:
      case lsp.CompletionItemKind.Struct:
      case lsp.CompletionItemKind.TypeParameter:
        return DefinitionKind.Type
      case lsp.CompletionItemKind.Module:
        return DefinitionKind.Package
      case lsp.CompletionItemKind.Keyword:
      case lsp.CompletionItemKind.Operator:
        return DefinitionKind.Statement
      case lsp.CompletionItemKind.EnumMember:
      case lsp.CompletionItemKind.Text:
      case lsp.CompletionItemKind.Constant:
        return DefinitionKind.Constant
      default:
        return DefinitionKind.Unknown
    }
  }

  private getInsertTextFormat(insertTextFormat: lsp.InsertTextFormat | undefined): InsertTextFormat {
    switch (insertTextFormat) {
      case lsp.InsertTextFormat.Snippet:
        return InsertTextFormat.Snippet
      default:
        return InsertTextFormat.PlainText
    }
  }

  async provideCompletion(ctx: CompletionContext, position: Position): Promise<CompletionList> {
    const lspCompletionList = await this.lspClient.getCompletionList(
      { signal: ctx.signal },
      {
        textDocument: ctx.textDocument.id,
        position: toLSPPosition(position)
      }
    )
    const { documentationResolver } = lspCompletionList
    const lineContent = ctx.textDocument.getLineContent(position.line)
    const isLineEnd = lineContent.length === position.column - 1
    const maybeItems = await Promise.all(
      lspCompletionList.items.map(async (item) => {
        const result: CompletionItem = {
          definition: item.data?.definition ?? null,
          label: item.label,
          kind: this.getCompletionItemKind(item.kind),
          filterSortText: item.filterText || item.label,
          insertText: item.label,
          insertTextFormat: this.getInsertTextFormat(item.insertTextFormat),
          textEdit: fromLSPCompletionItemTextEdit(item.textEdit),
          documentation: null,
          resolveDocumentation: null
        }

        if (item.insertText != null) {
          result.insertText = item.insertText
        }

        const defId = item.data?.definition
        const definition = defId != null ? await this.documentBase.getDocumentation(defId) : null

        if (definition != null && definition.hiddenFromList) return null

        if (definition != null) {
          result.kind = definition.kind
          result.documentation = definition.detail
          // Typically:
          // * The insertSnippet in definition stands for whole expression of the API
          // * The insertText from LS stands for identifier of the API
          // We use the insertSnippet to replace the insertText if the two conditions are both met:
          // 1. The inputting happens at the end of the line.
          //   If in the middle of the line, snippet may mess up the code
          // 2. The insertSnippet starts with the insertText.
          //   If not, that may be senarios like `Camera.zoom` (insertSnippet) vs `zoom` (insertText)
          if (result.textEdit == null && isLineEnd && definition.insertSnippet.startsWith(result.insertText)) {
            result.insertText = definition.insertSnippet
            result.insertTextFormat = InsertTextFormat.Snippet
          }
        }

        if (item.documentation != null) {
          result.documentation = fromLSPCompletionDocumentation(item.documentation)
        } else if (documentationResolver != null) {
          result.resolveDocumentation = createDocumentationResolver(item, documentationResolver)
        }

        return result
      })
    )
    return {
      items: maybeItems.filter((item) => item != null) as CompletionItem[],
      isIncomplete: lspCompletionList.isIncomplete
    }
  }
}

function fromLSPCompletionItemTextEdit(textEdit: lsp.CompletionItem['textEdit']): TextEdit | null {
  if (textEdit == null) return null
  if ('range' in textEdit) return fromLSPTextEdit(textEdit)
  return fromLSPTextEdit({ range: textEdit.insert, newText: textEdit.newText })
}

function fromLSPCompletionDocumentation(documentation: string | lsp.MarkupContent): DefinitionDocumentationString {
  return makeAdvancedMarkdownString(lsp.MarkupContent.is(documentation) ? documentation.value : documentation)
}

function createDocumentationResolver(
  item: lsp.CompletionItem,
  resolver: NonNullable<LSPCompletionList['documentationResolver']>
) {
  let resolved: { documentation: DefinitionDocumentationString | null } | null = null
  return async (signal: AbortSignal) => {
    if (resolved == null) {
      const documentation = await resolver({ signal }, item)
      if (documentation == null) {
        resolved ??= { documentation: null }
      } else {
        resolved = { documentation: fromLSPCompletionDocumentation(documentation) }
      }
      // A later selection can reuse a reply received after cancellation.
      signal.throwIfAborted()
    }
    return resolved.documentation
  }
}
