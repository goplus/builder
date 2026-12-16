import { shallowMount } from '@vue/test-utils'
import { markRaw, nextTick, reactive } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { GameProject } from '@/models/game/project'
import { projectTemplates } from '@/components/project/game/templates'
import { createI18n } from '@/utils/i18n'
import { Runtime } from './runtime'
import GameEditorView from './GameEditorView.vue'

const { useEditorCtx } = vi.hoisted(() => ({ useEditorCtx: vi.fn() }))
vi.mock('./EditorContextProvider.vue', () => ({ useEditorCtx }))
vi.mock('./copilot', () => ({ useSpxEditorCopilot: vi.fn() }))
vi.mock('./spx-code-editor', () => ({
  CodeEditorUI: {
    name: 'CodeEditorUI',
    props: ['codeFilePath', 'simpleMode', 'readOnly', 'readOnlyMessage'],
    template: '<div />'
  }
}))
vi.mock('./sprite/SpriteEditor.vue', () => ({ default: { name: 'SpriteEditor', template: '<div />' } }))
vi.mock('./stage/StageEditor.vue', () => ({ default: { name: 'StageEditor', template: '<div />' } }))
vi.mock('./preview/EditorPreview.vue', () => ({ default: { name: 'EditorPreview', template: '<div />' } }))
vi.mock('./panels/EditorPanels.vue', () => ({ default: { template: '<div />' } }))
vi.mock('./map-editor/MapEditor.vue', () => ({ default: { template: '<div />' } }))
vi.mock('@/components/copilot/DockedCopilotUI.vue', () => ({ default: { template: '<div />' } }))

const disposers: Array<() => void> = []
afterEach(() => disposers.splice(0).forEach((dispose) => dispose()))

function mountEditor(mode = 'simple', viewportSize?: GameProject['viewportSize']) {
  const project = new GameProject({ viewportSize })
  const runtime = new Runtime(project)
  const state = reactive({
    runtime: markRaw(runtime),
    selectedEditMode: mode,
    selected: { type: 'sprite', sprite: { codeFilePath: 'Cat.spx' } },
    codeReadOnly: false,
    codeReadOnlyReason: { en: 'Read-only reason', zh: '只读原因' }
  })
  useEditorCtx.mockReturnValue({ project, state })
  const wrapper = shallowMount(GameEditorView, {
    global: { plugins: [createI18n({ lang: 'en' })], directives: { radar: {} }, renderStubDefaultSlot: true }
  })
  disposers.push(() => wrapper.unmount())
  disposers.push(() => runtime.dispose())
  return { wrapper, state }
}

describe('Simple Mode code editing', () => {
  it.each(projectTemplates)('places the preview before the code editor in $id projects', ({ viewportSize }) => {
    const { wrapper } = mountEditor('simple', viewportSize)
    const preview = wrapper.getComponent({ name: 'EditorPreview' }).element
    const code = wrapper.getComponent({ name: 'CodeEditorUI' }).element
    expect(preview.compareDocumentPosition(code) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('keeps the code and resource panels mounted when the runtime console opens', async () => {
    const { wrapper, state } = mountEditor('default')
    const editor = wrapper.getComponent({ name: 'SpriteEditor' })
    const preview = wrapper.getComponent({ name: 'EditorPreview' })
    const panels = wrapper.getComponent({ name: 'EditorPanels' })
    state.runtime.setRunning({ mode: 'debug', initializing: false }, 'files-hash')
    await nextTick()
    expect(wrapper.getComponent({ name: 'SpriteEditor' }).vm).toBe(editor.vm)
    expect(wrapper.getComponent({ name: 'EditorPreview' }).vm).toBe(preview.vm)
    expect(wrapper.getComponent({ name: 'EditorPanels' }).vm).toBe(panels.vm)
    expect(Number(editor.attributes('bottom-inset'))).toBeGreaterThanOrEqual(80)
    expect(wrapper.getComponent({ name: 'ConsolePanel' }).isVisible()).toBe(true)
    state.runtime.setRunning({ mode: 'none' })
    await nextTick()
    expect(Number(editor.attributes('bottom-inset'))).toBe(0)
  })

  it('passes the shared read-only state to the editor without replacing it', async () => {
    const { wrapper, state } = mountEditor()
    const editor = () => wrapper.getComponent({ name: 'CodeEditorUI' })
    const instance = editor().vm
    expect(editor().props('readOnly')).toBe(false)
    state.codeReadOnly = true
    await nextTick()
    expect(editor().props('readOnly')).toBe(true)
    expect(editor().props('readOnlyMessage')).toEqual(state.codeReadOnlyReason)
    state.codeReadOnly = false
    await nextTick()
    expect(editor().props('readOnly')).toBe(false)
    expect(editor().vm).toBe(instance)
    expect(wrapper.findComponent({ name: 'EditorPreview' }).exists()).toBe(true)
  })

  it('uses the shared state when re-entering Simple Mode and leaves standard mode unchanged', async () => {
    const { wrapper, state } = mountEditor('default')
    state.codeReadOnly = true
    await nextTick()
    expect(wrapper.findComponent({ name: 'SpriteEditor' }).exists()).toBe(true)
    expect(wrapper.findComponent({ name: 'CodeEditorUI' }).exists()).toBe(false)
    state.selectedEditMode = 'simple'
    await nextTick()
    expect(wrapper.getComponent({ name: 'CodeEditorUI' }).props('readOnly')).toBe(true)
    state.selectedEditMode = 'default'
    state.codeReadOnly = false
    state.selectedEditMode = 'simple'
    await nextTick()
    expect(wrapper.getComponent({ name: 'CodeEditorUI' }).props('readOnly')).toBe(false)
  })
})
