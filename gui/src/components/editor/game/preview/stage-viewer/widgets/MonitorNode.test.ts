import { flushPromises, mount } from '@vue/test-utils'
import type { Group } from 'konva/lib/Group'
import type { Rect } from 'konva/lib/shapes/Rect'
import type { Text } from 'konva/lib/shapes/Text'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { ref, type Plugin } from 'vue'
import VueKonva from 'vue-konva'
import { GameProject } from '@/models/game/project'
import { Monitor, type MonitorInits } from '@/models/game/widget/monitor'
import { History } from '@/components/editor/common/history'
import { WidgetLocalConfig } from '@/components/editor/game/common/viewer/quick-config/utils'
import { color } from '@/components/ui/tokens'
import MonitorNode from './MonitorNode.vue'

const { useEditorCtx } = vi.hoisted(() => ({ useEditorCtx: vi.fn() }))
vi.mock('@/components/editor/game/EditorContextProvider.vue', () => ({ useEditorCtx }))
vi.mock('@/components/ui', () => ({ useUIVariables: () => ({ color }) }))

async function setup(inits: MonitorInits) {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    scale() {},
    clearRect() {},
    measureText: (text: string) => ({ width: text.length * 8 })
  } as unknown as CanvasRenderingContext2D)
  const project = new GameProject()
  const monitor = new Monitor('Monitor', { label: 'score', variableName: 'n', visible: true, ...inits })
  project.stage.addWidget(monitor)
  useEditorCtx.mockReturnValue({ project })
  const localConfig = new WidgetLocalConfig(monitor, new History(project))
  const group = ref<KonvaNodeInstance<Group>>()
  const wrapper = mount(
    {
      components: { MonitorNode },
      setup: () => ({ group, localConfig }),
      template: `<v-stage><v-layer :config="{ visible: false }"><v-group ref="group">
        <MonitorNode :local-config="localConfig" :viewport-size="{ width: 480, height: 360 }" />
      </v-group></v-layer></v-stage>`
    },
    { global: { plugins: [VueKonva as Plugin] } }
  )
  onTestFinished(() => {
    wrapper.unmount()
    project.dispose()
    vi.restoreAllMocks()
  })
  await flushPromises()
  return { monitor, node: group.value!.getNode().getChildren()[0] as Group }
}

describe('Monitor preview', () => {
  it('keeps the frame inside the stage origin and centers the placeholder as text changes', async () => {
    const { monitor, node } = await setup({ x: -240, y: 180, size: 1.5 })
    const [frame, value] = node.find<Rect>('Rect')
    const [label, text] = node.find<Text>('Text')
    expect(node.position()).toEqual({ x: 0, y: 0 })
    expect(node.scale()).toEqual({ x: 1.5, y: 1.5 })
    expect(node.getClientRect()).toMatchObject({ x: 0, y: 0 })
    expect(node.getChildren((child) => child.getClassName() === 'Shape')).toHaveLength(0)
    expect(label.zIndex()).toBeGreaterThan(frame.zIndex())
    expect(frame.stroke()).toBe(color.grey[700])
    expect(value.fill()).toBe(color.blue[700])
    expect(text.text()).toBe('{n}')
    expect(text.x() + text.width() / 2).toBeCloseTo(value.x() + value.width() / 2)
    const initialWidth = frame.width()
    monitor.setLabel('Personal best this round')
    monitor.setTarget('Lita')
    monitor.setVariableName('personalBest')
    await flushPromises()
    expect(text.text()).toBe('{Lita.personalBest}')
    expect(value.x()).toBeGreaterThan(label.x() + label.width())
    expect(text.x() + text.width()).toBeLessThan(value.x() + value.width())
    expect(value.x() + value.width()).toBeLessThan(frame.x() + frame.width())
    expect(frame.width()).toBeGreaterThan(initialWidth)
  })

  it.each([{ style: 'scratch' }, { mode: 2 }, { mode: 3 }, { mode: 4 }] as const)(
    'preserves the existing preview for %o',
    async (inits) => {
      const { node } = await setup(inits)
      expect(node.getChildren((child) => child.getClassName() === 'Shape')).toHaveLength(1)
      expect(node.find<Rect>('Rect').map((rect) => rect.fill())).toEqual([color.blue.main, color.turquoise[200]])
    }
  )
})
