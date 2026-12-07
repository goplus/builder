import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GameProject } from '@/models/game/project'
import MapSizeInput from './MapSizeInput.vue'

const { useEditorCtx } = vi.hoisted(() => ({ useEditorCtx: vi.fn() }))
vi.mock('../EditorContextProvider.vue', () => ({ useEditorCtx }))

const disposers: Array<() => void> = []

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  disposers.splice(0).forEach((dispose) => dispose())
  vi.clearAllTimers()
  vi.useRealTimers()
})

function mountMapSizeInput() {
  const project = new GameProject('owner', 'portrait', { viewportSize: { width: 307, height: 545 } })
  project.stage.setMapWidth(600)
  project.stage.setMapHeight(800)
  const doAction = vi.fn((_action: unknown, apply: () => void) => apply())
  useEditorCtx.mockReturnValue({ state: { history: { doAction } } })
  const wrapper = mount(MapSizeInput, {
    props: { project },
    global: {
      directives: { radar: {} },
      mocks: { $t: (message: { en: string }) => message.en }
    }
  })
  disposers.push(
    () => wrapper.unmount(),
    () => project.dispose()
  )
  return { project, wrapper, doAction }
}

describe('MapSizeInput', () => {
  it.each(['width', 'height'] as const)('clamps a portrait map %s to the viewport on blur', async (dimension) => {
    const { project, wrapper, doAction } = mountMapSizeInput()
    const input = wrapper.findAll('input')[dimension === 'width' ? 0 : 1]
    await input.trigger('focus')
    await input.setValue('100')
    await vi.advanceTimersByTimeAsync(300)
    expect(project.stage.getMapSize()).toEqual({ width: 600, height: 800 })

    await input.trigger('blur')
    await vi.advanceTimersByTimeAsync(300)
    expect(project.stage.getMapSize()).toEqual({
      width: 600,
      height: 800,
      [dimension]: project.viewportSize[dimension]
    })
    expect(input.element.value).toBe(String(project.viewportSize[dimension]))
    expect(doAction).toHaveBeenCalledTimes(1)
  })

  it.each(['width', 'height'] as const)('restores the viewport %s when the field is cleared', async (dimension) => {
    const { project, wrapper, doAction } = mountMapSizeInput()
    const input = wrapper.findAll('input')[dimension === 'width' ? 0 : 1]
    await input.trigger('focus')
    await input.setValue('')
    await input.trigger('blur')
    await vi.advanceTimersByTimeAsync(300)

    expect(project.stage.getMapSize()).toEqual({
      width: 600,
      height: 800,
      [dimension]: project.viewportSize[dimension]
    })
    expect(input.element.value).toBe(String(project.viewportSize[dimension]))
    expect(doAction).toHaveBeenCalledTimes(1)
  })

  it.each(['width', 'height'] as const)('allows a map %s larger than the viewport', async (dimension) => {
    const { project, wrapper, doAction } = mountMapSizeInput()
    const input = wrapper.findAll('input')[dimension === 'width' ? 0 : 1]
    await input.trigger('focus')
    await input.setValue('900')
    await input.trigger('blur')
    await vi.advanceTimersByTimeAsync(300)

    expect(project.stage.getMapSize()).toEqual({ width: 600, height: 800, [dimension]: 900 })
    expect(input.element.value).toBe('900')
    expect(doAction).toHaveBeenCalledTimes(1)
  })
})
