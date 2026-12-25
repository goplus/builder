import { ThumbnailUpdater } from '../../thumbnail-updater'
import { flushPromises, shallowMount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { defineComponent, shallowRef } from 'vue'
import { GameProject } from '@/models/game/project'
import { Sprite } from '@/models/game/sprite'
import { getNodeId } from '@/components/editor/game/common/viewer/common'
import SpriteNode from '@/components/editor/game/common/viewer/SpriteNode.vue'
import StageViewer from './StageViewer.vue'

const { useGameEditorState } = vi.hoisted(() => ({ useGameEditorState: vi.fn() }))
vi.mock('@/components/editor/game/GameEditorStateProvider.vue', () => ({ useGameEditorState }))
vi.mock('@/components/editor/game/spx-code-editor', () => ({ useCodeEditor: () => ({}) }))
vi.mock('@/utils/exception', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useMessageHandle: (fn: unknown) => ({ fn })
}))
vi.mock('@/utils/dom', () => ({ useContentSize: () => shallowRef({ width: 480, height: 360 }) }))

describe('Stage Viewer thumbnail capture', () => {
  it.each([true, false])('captures the sprites without editor overlays in simpleMode=%s', async (simpleMode) => {
    const project = new GameProject()
    const sprite = new Sprite('Lita')
    project.addSprite(sprite)
    let capture!: (name: string, signal: AbortSignal) => Promise<unknown>
    const thumbnailUpdater = new ThumbnailUpdater(project)
    vi.spyOn(thumbnailUpdater, 'bindScreenshotTaker').mockImplementation((taker) => {
      capture = taker
      return () => {}
    })
    useGameEditorState.mockReturnValue({ project, thumbnailUpdater, selectedSprite: sprite, selectedWidget: null })
    const toBlob = vi.fn<() => Promise<Blob>>()
    const withHidden = vi.fn((fn: () => Promise<Blob>) => fn())
    const wrapper = shallowMount(StageViewer, {
      props: { simpleMode },
      global: {
        directives: { radar: {} },
        stubs: {
          'v-rect': true,
          'v-group': defineComponent({
            methods: {
              getNode() {
                return {
                  hide: () => this.$el.setAttribute('hidden', ''),
                  show: () => this.$el.removeAttribute('hidden')
                }
              }
            },
            template: '<div><slot /></div>'
          }),
          'v-stage': { template: '<div><slot /></div>', methods: { getStage: () => ({ toBlob }) } },
          'v-layer': { template: '<div><slot /></div>' },
          NodeTransformer: { template: '<div />', methods: { withHidden } }
        }
      }
    })
    await flushPromises()
    const signal = AbortSignal.timeout(500)
    try {
      const spriteNode = wrapper.getComponent(SpriteNode)
      spriteNode.props('nodeReadyMap').set(getNodeId(sprite), true)
      if (simpleMode) {
        spriteNode.vm.$emit('mouseenter', {
          getName: () => sprite.name,
          getBounds: () => ({ x: 0, y: 0, width: 20, height: 20 })
        })
        await flushPromises()
      }
      const overlay = wrapper.getComponent({ name: simpleMode ? 'NameLabel' : 'SpritePivotMarker' })
      toBlob.mockImplementation(async () => {
        expect(overlay.isVisible()).toBe(false)
        expect(spriteNode.isVisible()).toBe(true)
        return new Blob(['image'], { type: 'image/jpeg' })
      })
      expect(overlay.isVisible()).toBe(true)
      expect(await capture('thumbnail', signal)).toBeDefined()
      expect(overlay.isVisible()).toBe(true)
      expect(toBlob).toHaveBeenCalledOnce()
      expect(withHidden).toHaveBeenCalledTimes(simpleMode ? 0 : 1)
    } finally {
      wrapper.unmount()
      project.dispose()
    }
  })
})
