import { shallowMount } from '@vue/test-utils'
import { nextTick, reactive } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { GameProject } from '@/models/game/project'
import GameEditorView from './GameEditorView.vue'

const { useEditorCtx } = vi.hoisted(() => ({ useEditorCtx: vi.fn() }))
vi.mock('vue-router', async (original) => ({
  ...(await original<object>()),
  useRoute: () => ({ query: {} })
}))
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

function mountEditor(mode = 'simple') {
  const project = new GameProject()
  const state = reactive({
    selectedEditMode: mode,
    runtime: { running: { mode: 'none' } },
    selected: { type: 'sprite', sprite: { codeFilePath: 'Cat.spx' } },
    codeReadOnly: false,
    codeReadOnlyReason: { en: 'Read-only reason', zh: '只读原因' }
  })
  useEditorCtx.mockReturnValue({ project, state })
  const wrapper = shallowMount(GameEditorView, {
    global: { directives: { radar: {} }, mocks: { $t: (msg: { en: string }) => msg.en }, renderStubDefaultSlot: true }
  })
  disposers.push(() => wrapper.unmount())
  return { wrapper, state }
}

it('keeps the runner mounted when switching between portrait and simplified previews', async () => {
  const { wrapper, state } = mountEditor('default')
  await wrapper.setProps({ layout: 'portrait' })
  state.runtime.running.mode = 'debug'
  const preview = () => wrapper.getComponent({ name: 'EditorPreview' }).vm
  const instance = preview()
  await wrapper.setProps({ layout: 'focused' })
  expect(preview()).toBe(instance)
  await wrapper.setProps({ layout: 'portrait' })
  expect(preview()).toBe(instance)
})

describe('Simple Mode code editing', () => {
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
