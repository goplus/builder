import { createApp } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import { mountPages, setupPageTests, signIn } from '../test'
import { createI18n } from '@/utils/i18n'
import { getHighlighter } from '@/utils/xgo/highlighter'
import { getProject } from '@/apis/project'
import { UIError } from '@/components/ui'
import * as monaco from '@/components/xgo-code-editor/monaco'
import { usePrefetchMonaco } from '@/components/editor/game/spx-code-editor'

vi.mock('@/components/xgo-code-editor/monaco', { spy: true })
vi.mock('@/utils/xgo/highlighter', { spy: true })

describe('Game code editor loading', () => {
  setupPageTests()

  it('retries after a failed initialization without reloading the project', async () => {
    await signIn()
    const load = vi.mocked(monaco.loadMonaco).mockClear()
    load.mockRejectedValueOnce(new Error('Monaco unavailable'))
    const { wrapper } = await mountPages('/editor/alice/game')
    await vi.waitFor(() => expect(wrapper.getComponent(UIError).text()).toContain('Failed to initialize code editor'))
    expect(wrapper.get('[inert] + * > nav').isVisible()).toBe(true)
    await wrapper.getComponent(UIError).get('button').trigger('click')
    await vi.waitFor(() => expect(wrapper.find('[inert] + * > nav').exists()).toBe(false))
    expect(getProject).toHaveBeenCalledOnce()
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('shares the SPX prefetch with XGo loads and retries after failure', async () => {
    const app = createApp({}).use(createI18n({ lang: 'zh' }))
    const highlighter = vi.mocked(getHighlighter).mockClear()
    highlighter.mockRejectedValueOnce(new Error('Prefetch failed'))
    app.runWithContext(usePrefetchMonaco)
    await expect(monaco.loadMonaco('zh')).rejects.toThrow('Prefetch failed')
    expect(highlighter).toHaveBeenCalledOnce()
    await monaco.loadMonaco('zh')
    app.runWithContext(usePrefetchMonaco)
    await monaco.loadMonaco('zh')
    expect(highlighter).toHaveBeenCalledTimes(2)
  })
})
