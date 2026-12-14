import { shallowMount } from '@vue/test-utils'
import { nextTick, reactive, ref } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { GameProject } from '@/models/game/project'
import * as dom from '@/utils/dom'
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

function mountEditor(mode = 'simple') {
  const project = new GameProject()
  const state = reactive({
    selectedEditMode: mode,
    selected: { type: 'sprite', sprite: { codeFilePath: 'Cat.spx' } },
    codeReadOnly: false,
    codeReadOnlyReason: { en: 'Read-only reason', zh: '只读原因' }
  })
  useEditorCtx.mockReturnValue({ project, state })
  const wrapper = shallowMount(GameEditorView, {
    global: {
      directives: { radar: {} },
      mocks: { $t: (message: { en: string }) => message.en },
      renderStubDefaultSlot: true
    }
  })
  disposers.push(() => wrapper.unmount())
  return { wrapper, state }
}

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

describe('4:3 preview controls', () => {
  it('limits the resizable layout to the standalone default editor', async () => {
    const contentSize = ref({ width: 1248, height: 728 })
    const size = vi.spyOn(dom, 'useContentSize').mockReturnValue(contentSize)
    try {
      const { wrapper, state } = mountEditor('default')
      const separator = () => wrapper.find('[role="separator"]')
      expect(separator().exists()).toBe(false)
      await wrapper.setProps({ standalone: true })
      expect(separator().attributes('aria-valuenow')).toBe('736')
      await separator().trigger('keydown', { key: 'Home' })
      expect(separator().attributes('aria-valuenow')).toBe('536')
      expect(separator().attributes('aria-valuemin')).toBe('536')
      contentSize.value.width = 868
      // Wait for the preview to stack above the full-width editor.
      await nextTick()
      expect(wrapper.find('.stacked-preview').exists()).toBe(true)
      expect(separator().exists()).toBe(false)
      expect(wrapper.getComponent({ name: 'SpriteEditor' }).attributes('pane-width')).toBe('868')
      contentSize.value.width = 1248
      // Restoring sufficient width also restores the previously selected split.
      await nextTick()
      expect(separator().attributes('aria-valuenow')).toBe('536')
      await separator().trigger('keydown', { key: 'End' })
      expect(separator().attributes('aria-valuenow')).toBe('736')
      expect(separator().attributes('aria-valuemax')).toBe('736')
      for (const mode of ['map', 'simple']) {
        state.selectedEditMode = mode
        // Wait for the selected editor mode to replace or hide the normal panels.
        await nextTick()
        expect(separator().exists()).toBe(false)
      }
    } finally {
      size.mockRestore()
    }
  })
})
