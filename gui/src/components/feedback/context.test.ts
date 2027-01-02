import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { routeLocationKey } from 'vue-router'
import { createI18n } from '@/utils/i18n'
import { fromText } from '@/models/common/file'
import { RuntimeOutputKind } from '@/components/editor/game/editor-state/runtime'
import { DiagnosticSeverity } from '@/components/xgo-code-editor'
import { provideFeedback, useRegisterFeedbackContextCollector, useSendFeedback } from './index'
import {
  feedbackContextSchema,
  fitContextSize,
  type FeedbackContext,
  type FeedbackContextCollector,
  type FeedbackContextInput
} from './context'
import { saveProjectSnapshot } from './project-snapshot'

vi.mock('./project-snapshot', { spy: true })

const openModal = vi.fn<(props: { prepareContext: () => Promise<FeedbackContext> }) => void>()
vi.mock('@/components/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/ui')>()),
  useModal: () => openModal
}))
vi.mock('./FeedbackModal.vue', () => ({ default: {} }))

async function openFeedback(
  collector: FeedbackContextCollector | null,
  path = '/editor/alice/space',
  language: 'en' | 'zh' = 'en'
) {
  let send!: ReturnType<typeof useSendFeedback>
  const Entry = defineComponent({
    setup() {
      if (collector != null) useRegisterFeedbackContextCollector(collector)
      send = useSendFeedback()
      return () => null
    }
  })
  const wrapper = mount(
    {
      setup() {
        provideFeedback()
        return () => h(Entry)
      }
    },
    { global: { plugins: [createI18n({ lang: language })], provide: { [routeLocationKey]: { fullPath: path } } } }
  )
  await send('profileMenu')
  wrapper.unmount()
  return openModal.mock.calls[0][0].prepareContext
}

const snapshotUrl = 'kodo://test/files/project-snapshot.json'

function makeInput(): FeedbackContextInput {
  return {
    project: { identifier: 'alice/space', displayName: 'Space' },
    files: { 'main.spx': fromText('main.spx', 'println 1') }
  }
}

describe('useSendFeedback', () => {
  beforeEach(() => {
    openModal.mockClear()
    vi.mocked(saveProjectSnapshot).mockReset().mockResolvedValue(snapshotUrl)
  })

  it('captures only page information outside of the editor', async () => {
    const prepareContext = await openFeedback(null, '/explore?tab=hot', 'zh')
    const context = await prepareContext()
    expect(context).toEqual({
      source: 'profileMenu',
      page: { path: '/explore?tab=hot', language: 'zh' }
    })
  })

  it('uploads only on submission and includes diagnostics and runtime outputs in the stored format', async () => {
    const input = makeInput()
    let finish!: (input: FeedbackContextInput) => void
    const collect = vi.fn(
      () =>
        new Promise<FeedbackContextInput>((resolve) => {
          finish = resolve
        })
    )
    const diagnostics = [{ file: 'main.spx', severity: DiagnosticSeverity.Warning, line: 1, message: 'warning' }]
    input.diagnostics = diagnostics
    input.runtimeOutputs = [
      { time: new Date(0).toISOString(), kind: RuntimeOutputKind.Error, file: null, line: null, message: 'failed' }
    ]
    const prepareContext = await openFeedback({ collect })
    expect(collect).toHaveBeenCalledOnce()
    expect(prepareContext).toBeTypeOf('function')
    finish(input)
    await Promise.resolve()
    expect(saveProjectSnapshot).not.toHaveBeenCalled()
    const context = await prepareContext()
    expect(context).not.toHaveProperty('files')
    expect(saveProjectSnapshot).toHaveBeenCalledWith(input.files, expect.any(AbortSignal))
    expect(feedbackContextSchema.parse(context)).toMatchObject({
      project: input.project,
      diagnostics,
      runtimeOutputs: input.runtimeOutputs,
      projectSnapshotUrl: snapshotUrl
    })
  })

  it('still provides page information when collection fails', async () => {
    const prepareContext = await openFeedback(
      { collect: vi.fn().mockRejectedValue(new Error('collection failed')) },
      '/explore'
    )
    expect(await prepareContext()).toEqual({
      source: 'profileMenu',
      page: { path: '/explore', language: 'en' }
    })
    expect(saveProjectSnapshot).not.toHaveBeenCalled()
  })

  it('drops the largest items when Context exceeds the size limit', async () => {
    const outputs = Array.from({ length: 20 }, () => ({
      kind: RuntimeOutputKind.Log,
      file: null,
      line: null,
      time: new Date(0).toISOString(),
      message: 'x'.repeat(100)
    }))

    const prepareContext = await openFeedback({ collect: async () => ({ ...makeInput(), runtimeOutputs: outputs }) })
    const context = await prepareContext()
    fitContextSize(context, 512)

    expect(context.runtimeOutputs).toBeUndefined()
    expect(context.project).toBeDefined()
    expect(new TextEncoder().encode(JSON.stringify(context)).length).toBeLessThanOrEqual(512)

    const retried = await prepareContext()
    expect(retried.runtimeOutputs).toHaveLength(outputs.length)
  })

  it('omits the project snapshot when it cannot be saved', async () => {
    vi.mocked(saveProjectSnapshot).mockRejectedValue(new Error('upload failed'))

    const prepareContext = await openFeedback({ collect: async () => makeInput() })
    const context = await prepareContext()

    expect(context.project).toBeDefined()
    expect(context.diagnostics).toBeUndefined()
    expect(context.runtimeOutputs).toBeUndefined()
    expect(context.projectSnapshotUrl).toBeUndefined()
  })
})
