import { flushPromises, shallowMount } from '@vue/test-utils'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import Emitter from '@/utils/emitter'
import { makeAdvancedMarkdownString, type DefinitionDocumentationString } from '../../common'
import type { monaco } from '../../monaco'
import { CompletionItemKind, InsertTextFormat, type CompletionController, type InternalCompletionItem } from '.'
import CompletionCard from './CompletionCard.vue'

vi.mock('../CodeEditorUI.vue', () => ({
  useCodeEditorUICtx: () => ({ ui: { monaco: { KeyCode: { DownArrow: 1, UpArrow: 2 } } } })
}))

function createItem(label: string, index: number): InternalCompletionItem {
  return {
    definition: null,
    label,
    kind: CompletionItemKind.Function,
    filterSortText: label,
    insertText: label,
    insertTextFormat: InsertTextFormat.PlainText,
    textEdit: null,
    documentation: null,
    resolveDocumentation: null,
    score: null,
    labelScore: null,
    originalIdx: index
  }
}

function mountCard(items: InternalCompletionItem[]) {
  const events = new Emitter<{ editorKeydown: monaco.IKeyboardEvent }>()
  const controller = { on: events.on.bind(events) } as unknown as CompletionController
  const wrapper = shallowMount(CompletionCard, {
    props: { controller, items },
    global: { renderStubDefaultSlot: true }
  })
  onTestFinished(() => wrapper.unmount())
  const moveDown = () =>
    events.emit('editorKeydown', {
      keyCode: 1,
      preventDefault: vi.fn(),
      stopPropagation: vi.fn()
    } as unknown as monaco.IKeyboardEvent)
  const documentation = () => wrapper.findComponent({ name: 'MarkdownView' }).props('value')
  return { wrapper, moveDown, documentation }
}

describe('CompletionCard documentation', () => {
  it('resolves the selected item and ignores a response for a previous selection', async () => {
    const fallback = makeAdvancedMarkdownString('First fallback')
    const secondDocumentation = makeAdvancedMarkdownString('Second documentation')
    let finishFirst!: (documentation: DefinitionDocumentationString) => void
    const resolveFirst = vi.fn(
      (_signal: AbortSignal) =>
        new Promise<DefinitionDocumentationString>((resolve) => {
          finishFirst = resolve
        })
    )
    const resolveSecond = vi.fn(async () => secondDocumentation)
    const items = [
      { ...createItem('First', 0), documentation: fallback, resolveDocumentation: resolveFirst },
      { ...createItem('Second', 1), resolveDocumentation: resolveSecond }
    ]
    const { wrapper, moveDown, documentation } = mountCard(items)
    expect(resolveFirst).toHaveBeenCalledOnce()
    expect(resolveSecond).not.toHaveBeenCalled()
    expect(documentation()).toBe(fallback.value)

    await wrapper.setProps({ items: items.map((item) => ({ ...item })) })
    expect(resolveFirst).toHaveBeenCalledOnce()

    moveDown()
    await flushPromises()
    expect(resolveFirst.mock.calls[0][0].aborted).toBe(true)
    expect(resolveSecond).toHaveBeenCalledOnce()
    expect(documentation()).toBe(secondDocumentation.value)

    finishFirst(makeAdvancedMarkdownString('Stale documentation'))
    await flushPromises()
    expect(documentation()).toBe(secondDocumentation.value)
  })

  it('keeps the existing documentation when resolve returns no documentation', async () => {
    const fallback = makeAdvancedMarkdownString('First fallback')
    const { documentation } = mountCard([
      { ...createItem('First', 0), documentation: fallback, resolveDocumentation: async () => null }
    ])
    await flushPromises()
    expect(documentation()).toBe(fallback.value)
  })
})
