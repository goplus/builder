import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { createI18n } from '@/utils/i18n'
import { isDeveloperMode } from '@/utils/developer-mode'
import { getContentBoundingRect } from '@/utils/img'
import { FS } from '@/models/common/fs'
import { File } from '@/models/common/file'
import { Costume } from '@/models/game/costume'
import { CollisionShapeType, Sprite } from '@/models/game/sprite'
import PivotCollisionEditor from './PivotCollisionEditor.vue'

vi.mock('@/components/editor/common/EditorStateProvider.vue', () => ({
  useEditorState: () => ({ history: { doAction: async (_: unknown, fn: () => void) => fn() } })
}))

const messages = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock('@/components/ui', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useMessage: () => messages
}))
vi.mock('@/utils/img-rendering', () => ({ useRenderableImage: () => [ref(null)] }))
vi.mock('@/utils/dom', () => ({ useContentSize: () => ref({ width: 640, height: 320 }) }))
vi.mock('@/utils/img', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getContentBoundingRect: vi.fn(async () => ({ x: 20, y: 12, width: 120, height: 80 }))
}))

const shapeStub = (name: string) =>
  defineComponent({
    name,
    props: { config: { type: Object, required: true } },
    setup: () => {
      const node = { nodes: vi.fn(), boundBoxFunc: vi.fn() }
      return { getNode: () => node }
    },
    template: '<div><slot /></div>'
  })

function makeEditor(type: CollisionShapeType, params: number[], collisionEditingEnabled = true) {
  const sprite = new Sprite(new FS(), 'Test', '', {
    size: 2,
    heading: 135,
    collisionShapeType: type,
    collisionShapeParams: params
  })
  sprite.addCostume(
    new Costume(
      new FS(),
      'body',
      new File('body.png', async () => new ArrayBuffer(0), {
        type: 'image/png',
        meta: { imgSize: { width: 240, height: 200 } }
      }),
      { pivot: { x: 25, y: 18.75 }, bitmapResolution: 4 }
    )
  )
  const wrapper = mount(
    defineComponent({
      setup: () => () =>
        h(PivotCollisionEditor, {
          sprite,
          collisionEditingEnabled
        })
    }),
    {
      global: {
        plugins: [createI18n({ lang: 'en' })],
        directives: { radar: {} },
        stubs: {
          UIButton: { props: ['disabled'], template: '<button :disabled="disabled"><slot /></button>' },
          UITooltip: { template: '<slot name="trigger" />' },
          'v-stage': shapeStub('v-stage'),
          'v-layer': shapeStub('v-layer'),
          'v-circle': shapeStub('v-circle'),
          'v-rect': shapeStub('v-rect'),
          'v-group': shapeStub('v-group'),
          'v-line': shapeStub('v-line'),
          'v-text': shapeStub('v-text'),
          'v-image': shapeStub('v-image'),
          'v-custom-transformer': shapeStub('v-custom-transformer')
        }
      }
    }
  )
  return { sprite, wrapper }
}

async function setupShapeEditor(type: CollisionShapeType, params: readonly number[], enabled = true) {
  const { sprite, wrapper } = makeEditor(type, [...params], enabled)
  onTestFinished(() => {
    if (wrapper.exists()) wrapper.unmount()
    sprite.dispose()
    vi.restoreAllMocks()
  })
  await flushPromises()
  const options = () => wrapper.findAll('[role="button"][aria-pressed]')
  const selectShape = async (index: number, event: 'click' | 'keydown' = 'click') => {
    await options()[index].trigger(event, { key: 'Enter' })
    await flushPromises()
  }
  const save = async () => {
    await wrapper.get('button:last-child').trigger('click')
    await flushPromises()
  }
  return { sprite, wrapper, options, selectShape, save }
}

describe('PivotCollisionEditor', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    isDeveloperMode.value = false
    vi.mocked(getContentBoundingRect).mockReset().mockResolvedValue({ x: 20, y: 12, width: 120, height: 80 })
  })

  it.each([
    [false, true, 0],
    [true, false, 0],
    [true, true, 4]
  ])('gates shape selection by developer mode=%s and collision editing=%s', async (developerMode, enabled, count) => {
    isDeveloperMode.value = developerMode
    const { wrapper, options } = await setupShapeEditor(CollisionShapeType.Auto, [], enabled)
    expect(options()).toHaveLength(count)
    if (count > 0) {
      expect(wrapper.text()).toContain('Collision shape')
      expect(options().map((option) => option.attributes('aria-pressed'))).toEqual(['true', 'false', 'false', 'false'])
      expect(wrapper.findComponent({ name: 'v-custom-transformer' }).exists()).toBe(false)
      expect(wrapper.get('button:last-child').attributes('disabled')).toBeDefined()
    }
  })

  it.each([
    [CollisionShapeType.Auto, [], 1, CollisionShapeType.Rect, [30, 20]],
    [CollisionShapeType.Auto, [], 2, CollisionShapeType.Circle, [15]],
    [CollisionShapeType.Auto, [], 3, CollisionShapeType.Capsule, [5, 20]],
    [CollisionShapeType.None, [], 1, CollisionShapeType.Rect, [30, 20]],
    [CollisionShapeType.None, [], 2, CollisionShapeType.Circle, [15]],
    [CollisionShapeType.None, [], 3, CollisionShapeType.Capsule, [5, 20]],
    [CollisionShapeType.Rect, [0, 20], 2, CollisionShapeType.Circle, [15]],
    [CollisionShapeType.Rect, [20, 0], 3, CollisionShapeType.Capsule, [5, 20]]
  ] as const)(
    'previews and saves %s (%j) as option %i with usable bounds',
    async (initialType, initialParams, index, type, params) => {
      isDeveloperMode.value = true
      const { sprite, wrapper, options, selectShape, save } = await setupShapeEditor(initialType, initialParams)
      await selectShape(index, initialType === CollisionShapeType.Auto ? 'keydown' : 'click')
      expect(options()[index].attributes('aria-pressed')).toBe('true')
      expect(wrapper.findComponent({ name: 'v-custom-transformer' }).exists()).toBe(true)
      expect(sprite.collisionShapeType).toBe(initialType)
      await save()
      expect(sprite.collisionShapeType).toBe(type)
      expect(sprite.collisionShapeParams).toEqual(params)
      expect(sprite.collisionPivot).toEqual({ x: -5, y: 5.75 })
    }
  )

  it('uses the full costume bounds when no non-transparent content is available', async () => {
    isDeveloperMode.value = true
    vi.mocked(getContentBoundingRect).mockResolvedValueOnce({ x: 0, y: 0, width: 0, height: 0 })
    const { sprite, wrapper, selectShape, save } = await setupShapeEditor(CollisionShapeType.None, [])
    await selectShape(1)
    expect(wrapper.getComponent({ name: 'v-rect' }).props('config')).toMatchObject({
      x: 0,
      y: 0,
      width: 60,
      height: 50,
      draggable: true
    })
    await save()
    expect(sprite.collisionShapeType).toBe(CollisionShapeType.Rect)
    expect(sprite.collisionShapeParams).toEqual([60, 50])
  })

  it.each([
    [CollisionShapeType.Rect, [18, 24], 1, 'v-rect'],
    [CollisionShapeType.Circle, [7], 2, 'v-circle'],
    [CollisionShapeType.Capsule, [4, 26], 3, 'v-rect']
  ] as const)('restores the previous %s geometry after previewing Automatic', async (type, params, index, nodeName) => {
    isDeveloperMode.value = true
    const { sprite, wrapper, selectShape, save } = await setupShapeEditor(type, params)
    const originalConfig = { ...wrapper.getComponent({ name: nodeName }).props('config') }
    for (let preview = 0; preview < 2; preview++) {
      await selectShape(0)
      expect(wrapper.findComponent({ name: 'v-custom-transformer' }).exists()).toBe(false)
      await selectShape(index)
      expect(wrapper.getComponent({ name: nodeName }).props('config')).toEqual(originalConfig)
    }
    await save()
    expect(sprite.collisionShapeType).toBe(type)
    expect(sprite.collisionShapeParams).toEqual(params)
    expect(sprite.collisionPivot).toEqual({ x: 0, y: 0 })
  })

  it('does not restore empty capsule bounds after previewing Automatic', async () => {
    isDeveloperMode.value = true
    const { sprite, selectShape, save } = await setupShapeEditor(CollisionShapeType.Capsule, [0, 0])
    await selectShape(0)
    await selectShape(3)
    await save()
    expect(sprite.collisionShapeType).toBe(CollisionShapeType.Capsule)
    expect(sprite.collisionShapeParams).toEqual([5, 20])
  })

  it('leaves the model unchanged when neither content nor costume has usable bounds', async () => {
    isDeveloperMode.value = true
    vi.mocked(getContentBoundingRect).mockResolvedValueOnce({ x: 0, y: 0, width: 0, height: 0 })
    const { sprite, wrapper, selectShape } = await setupShapeEditor(CollisionShapeType.None, [])
    vi.spyOn(sprite.defaultCostume!, 'getSize').mockResolvedValue({ width: 0, height: 0 })
    await selectShape(1)
    expect(messages.error).toHaveBeenCalledWith('Failed to change collision shape')
    expect(wrapper.get('button:last-child').attributes('disabled')).toBeDefined()
    expect(sprite.collisionShapeType).toBe(CollisionShapeType.None)
    expect(sprite.collisionShapeParams).toEqual([])
  })

  it('keeps unsaved manual resizing and positioning across an Automatic preview', async () => {
    isDeveloperMode.value = true
    const { sprite, wrapper, selectShape, save } = await setupShapeEditor(CollisionShapeType.Rect, [12, 16])
    wrapper.getComponent({ name: 'v-rect' }).vm.$emit('transformend', {
      target: {
        x: () => 8,
        y: () => 12,
        width: () => 12,
        height: () => 16,
        scaleX: vi.fn(() => 1.5),
        scaleY: vi.fn(() => 1.25)
      }
    })
    await flushPromises()
    await selectShape(0)
    await selectShape(1)
    expect(wrapper.getComponent({ name: 'v-rect' }).props('config')).toMatchObject({
      x: 8,
      y: 12,
      width: 18,
      height: 20,
      draggable: true
    })
    expect(sprite.collisionShapeParams).toEqual([12, 16])
    await save()
    expect(sprite.collisionShapeParams).toEqual([18, 20])
    expect(sprite.collisionPivot).toEqual({ x: -8, y: -3.25 })
  })

  it('restores Automatic from a circle without keeping explicit shape parameters', async () => {
    isDeveloperMode.value = true
    const { sprite, wrapper, options, selectShape, save } = await setupShapeEditor(CollisionShapeType.Circle, [10])
    expect(options()[2].attributes('aria-pressed')).toBe('true')
    await selectShape(0)
    expect(sprite.collisionShapeType).toBe(CollisionShapeType.Circle)
    expect(wrapper.findComponent({ name: 'v-custom-transformer' }).exists()).toBe(false)
    await save()
    expect(sprite.collisionShapeType).toBe(CollisionShapeType.Auto)
    expect(sprite.collisionShapeParams).toEqual([])
  })

  it('discards an unsaved shape switch when the editor closes', async () => {
    isDeveloperMode.value = true
    const { sprite, wrapper, options, selectShape } = await setupShapeEditor(CollisionShapeType.Rect, [30, 20])
    await selectShape(2)
    expect(options()[2].attributes('aria-pressed')).toBe('true')
    expect(wrapper.findComponent({ name: 'v-custom-transformer' }).exists()).toBe(true)
    expect(wrapper.getComponent({ name: 'v-circle' }).props('config')).toMatchObject({ radius: 15 })
    expect(sprite.collisionShapeType).toBe(CollisionShapeType.Rect)
    wrapper.unmount()
    expect(sprite.collisionShapeType).toBe(CollisionShapeType.Rect)
    expect(sprite.collisionShapeParams).toEqual([30, 20])
  })

  it.each([true, false])('preserves circle parameters on a pivot-only save (collision editing=%s)', async (enabled) => {
    const { sprite, wrapper } = makeEditor(CollisionShapeType.Circle, [10], enabled)
    try {
      await flushPromises()
      const pivot = wrapper.getComponent({ name: 'v-group' })
      pivot.vm.$emit('dragend', { target: { x: () => 30, y: () => 20 } })
      await wrapper.vm.$nextTick()
      await wrapper.get('button:last-child').trigger('click')
      await flushPromises()
      expect(messages.success).toHaveBeenCalledWith(
        enabled ? 'Save sprite pivot and collision successfully' : 'Save sprite pivot successfully'
      )
      expect(sprite.collisionShapeType).toBe(CollisionShapeType.Circle)
      expect(sprite.collisionShapeParams).toEqual([10])
      expect(sprite.collisionPivot).toEqual({ x: -5, y: 1.25 })
    } finally {
      wrapper.unmount()
      sprite.dispose()
    }
  })

  it.each([true, false])(
    'reports save failure for the enabled editing scope (collision editing=%s)',
    async (enabled) => {
      const { sprite, wrapper } = makeEditor(CollisionShapeType.Circle, [10], enabled)
      try {
        await flushPromises()
        vi.spyOn(sprite, 'applyCostumesPivotChange').mockImplementation(() => {
          throw new Error('Save failed')
        })
        wrapper.getComponent({ name: 'v-group' }).vm.$emit('dragend', { target: { x: () => 30, y: () => 20 } })
        await wrapper.vm.$nextTick()
        await wrapper.get('button:last-child').trigger('click')
        await flushPromises()
        expect(messages.error).toHaveBeenCalledWith(
          enabled ? 'Failed to update sprite pivot or collision' : 'Failed to update sprite pivot'
        )
      } finally {
        vi.restoreAllMocks()
        wrapper.unmount()
        sprite.dispose()
      }
    }
  )

  it('saves an edited circle using its center and one radius', async () => {
    const { sprite, wrapper } = makeEditor(CollisionShapeType.Circle, [10])
    try {
      await flushPromises()
      const circle = wrapper.getComponent({ name: 'v-circle' })
      circle.vm.$emit('transformend', {
        target: {
          x: () => 45,
          y: () => 25,
          width: () => 20,
          height: () => 20,
          scaleX: vi.fn(() => 2),
          scaleY: vi.fn(() => 2)
        }
      })
      await wrapper.vm.$nextTick()
      await wrapper.get('button:last-child').trigger('click')
      await flushPromises()
      expect(sprite.collisionShapeType).toBe(CollisionShapeType.Circle)
      expect(sprite.collisionShapeParams).toEqual([20])
      expect(sprite.collisionPivot).toEqual({ x: 20, y: -6.25 })
    } finally {
      wrapper.unmount()
      sprite.dispose()
    }
  })

  it('edits a capsule and rejects bounds wider than their height', async () => {
    const { sprite, wrapper } = makeEditor(CollisionShapeType.Capsule, [14, 56])
    try {
      await flushPromises()
      const transformer = wrapper.getComponent({ name: 'v-custom-transformer' })
      const constrain = transformer.vm.getNode().boundBoxFunc.mock.calls[0][0]
      const oldBounds = { x: 10, y: 20, width: 28, height: 56, rotation: 0 }
      const validBounds = { ...oldBounds, width: 42, height: 70 }
      expect(constrain(oldBounds, validBounds)).toBe(validBounds)
      expect(constrain(oldBounds, { ...oldBounds, width: 70, height: 42 })).toBe(oldBounds)
      const circleBounds = { ...oldBounds, width: 42, height: 42 }
      expect(constrain(oldBounds, circleBounds)).toBe(circleBounds)
      const capsule = wrapper.getComponent({ name: 'v-rect' })
      expect(capsule.props('config')).toMatchObject({ draggable: true, cornerRadius: 14 })
      capsule.vm.$emit('transformend', {
        target: {
          x: () => 30,
          y: () => 10,
          width: () => 28,
          height: () => 56,
          scaleX: vi.fn(() => 1.5),
          scaleY: vi.fn(() => 1.25)
        }
      })
      await wrapper.vm.$nextTick()
      expect(capsule.props('config').cornerRadius).toBe(21)
      await wrapper.get('button:last-child').trigger('click')
      await flushPromises()
      expect(sprite.collisionShapeType).toBe(CollisionShapeType.Capsule)
      expect(sprite.collisionShapeParams).toEqual([21, 70])
      expect(sprite.collisionPivot).toEqual({ x: 26, y: -26.25 })
    } finally {
      wrapper.unmount()
      sprite.dispose()
    }
  })
})
