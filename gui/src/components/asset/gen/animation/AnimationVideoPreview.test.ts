import { flushPromises, shallowMount, type VueWrapper } from '@vue/test-utils'
import { nextTick, ref } from 'vue'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { createI18n } from '@/utils/i18n'
import { registerPlayer } from '@/utils/player-registry'
import { mockFile } from '@/models/common/test'
import AnimationVideoPreview from './AnimationVideoPreview.vue'

const { extractAudioClip } = vi.hoisted(() => ({
  extractAudioClip: vi.fn<() => Promise<Blob | null>>()
}))

vi.mock('@/utils/audio', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/audio')>()),
  extractAudioClip
}))

vi.mock('@/utils/file', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/file')>()),
  useFileUrl: () => [ref('blob:animation')]
}))

vi.mock('@/components/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/ui')>()),
  useMessage: () => ({ error: vi.fn(), success: vi.fn(), info: vi.fn(), warning: vi.fn() })
}))

async function setup(duration = 5, audible = false, keepSound: boolean | null = true) {
  extractAudioClip.mockResolvedValue(audible ? new Blob() : null)
  const wrapper: VueWrapper = shallowMount(AnimationVideoPreview, {
    props: {
      video: mockFile('animation.mp4'),
      framesConfig: null,
      keepSound,
      'onUpdate:keepSound': (value: boolean) => wrapper.setProps({ keepSound: value })
    },
    global: {
      plugins: [createI18n({ lang: 'en' })],
      directives: { radar: () => {} },
      stubs: { UIButton: false, UITooltip: { template: '<div><slot /><slot name="trigger" /></div>' } }
    }
  })
  onTestFinished(() => wrapper.unmount())
  // Wait for the initial video element ref binding and immediate watchers to settle.
  await nextTick()
  const video = wrapper.get('video')
  Object.defineProperty(video.element, 'duration', { configurable: true, value: duration })
  await video.trigger('loadedmetadata')
  vi.spyOn(wrapper.get('.track-inner').element, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 0, 500, 20))
  for (const marker of wrapper.findAll('.segment-marker')) marker.element.setPointerCapture = vi.fn()
  wrapper.get('.seek-surface').element.setPointerCapture = vi.fn()

  async function move(clientX: number, type = 'pointermove') {
    window.dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX }))
    // Wait for segment style and emitted framesConfig updates after pointer events.
    await nextTick()
  }
  async function start(side: 'left' | 'right', clientX: number) {
    await wrapper.get(`.segment-marker.${side}`).trigger('pointerdown', { pointerId: 1, clientX })
  }
  // Start each test with a 1–4s cut range in the 5s video.
  await start('left', 100)
  await move(200)
  await move(200, 'pointerup')
  await start('right', 600)
  await move(500)
  await move(500, 'pointerup')
  return { wrapper, start, move }
}

describe('Animation trim dragging', () => {
  it.each(['left', 'right'] as const)('preserves the grab position at the center of the %s handle', async (side) => {
    const { wrapper, start, move } = await setup()
    const segment = wrapper.get<HTMLDivElement>('.segment')
    const initialStyle = segment.attributes('style')
    const clientX = side === 'left' ? 194 : 506
    await start(side, clientX)
    await move(clientX)
    expect(segment.attributes('style')).toBe(initialStyle)

    const movedX = clientX + (side === 'left' ? 20 : -20)
    await move(movedX)
    expect(parseFloat(segment.element.style[side])).toBeCloseTo(24)
    expect(parseFloat(segment.element.style[side === 'left' ? 'right' : 'left'])).toBeCloseTo(20)
    await move(movedX, 'pointerup')
    expect(wrapper.emitted('update:framesConfig')!.at(-1)).toEqual([
      { startTime: side === 'left' ? 1200 : 1000, duration: 2800, interval: 100 }
    ])
  })

  it('keeps the exact end of a video when the last frame interval is partial', async () => {
    const { wrapper, start, move } = await setup(5.175)
    expect(wrapper.emitted('defaultFramesConfig')![0]).toEqual([{ startTime: 0, duration: 5175, interval: 100 }])
    await start('right', 500)
    await move(650)
    await move(650, 'pointerup')
    const [range] = wrapper.emitted('update:framesConfig')!.at(-1)! as [{ startTime: number; duration: number }]
    expect(range.startTime + range.duration).toBe(5175)
  })

  it('keeps preview seeking anchored to the pointer without changing the cut range', async () => {
    const { wrapper, move } = await setup()
    const initialStyle = wrapper.get('.segment').attributes('style')
    const updates = wrapper.emitted('update:framesConfig')!.length
    await wrapper.get('.seek-surface').trigger('pointerdown', { pointerId: 1, clientX: 350 })
    expect(wrapper.get('video').element.currentTime).toBe(2.5)
    await move(400)
    expect(wrapper.get('video').element.currentTime).toBe(3)
    await move(400, 'pointerup')
    expect(wrapper.get('.segment').attributes('style')).toBe(initialStyle)
    expect(wrapper.emitted('update:framesConfig')).toHaveLength(updates)
  })

  it('keeps the last selectable frame start compatible with the extract API', async () => {
    const { wrapper, start, move } = await setup(5.175)
    await start('right', 500)
    await move(650)
    await move(650, 'pointerup')
    await start('left', 200)
    await move(700)
    await move(700, 'pointerup')
    const [range] = wrapper.emitted('update:framesConfig')!.at(-1)! as [{ startTime: number; duration: number }]
    expect(range).toEqual({ startTime: 5000, duration: 175, interval: 100 })
  })
})

describe('Animation video sound button', () => {
  async function ready(wrapper: Awaited<ReturnType<typeof setup>>['wrapper']) {
    await wrapper.get('video').trigger('loadeddata')
    await flushPromises()
    return wrapper.get('video').element
  }

  it('plays with sound and hides the sound button when the video has no audible audio', async () => {
    const { wrapper } = await setup(5, false)
    const video = await ready(wrapper)

    expect(video.muted).toBe(false)
    expect(wrapper.find('button[aria-pressed]').exists()).toBe(false)
  })

  it('plays only what will be adopted, and coordinates with other players', async () => {
    const { wrapper } = await setup(5, true)
    const video = await ready(wrapper)
    vi.spyOn(video, 'play').mockResolvedValue()
    vi.spyOn(video, 'pause').mockImplementation(() => {})
    const toggle = wrapper.get('button[aria-pressed]')
    expect(toggle.attributes('aria-pressed')).toBe('true')
    expect(toggle.text()).toBe('With original sound')

    await toggle.trigger('click')
    expect(video.muted).toBe(true)
    expect(toggle.attributes('aria-pressed')).toBe('false')
    expect(toggle.text()).toBe('Without original sound')

    const otherPlayerStopped = vi.fn()
    const otherPlayer = registerPlayer(otherPlayerStopped)
    otherPlayer.onStart()

    const playHandler = wrapper.getComponent({ name: 'PlayControl' }).props('playHandler') as () => Promise<void>
    await playHandler()
    // Wait for the playback watcher to notify the central player registry.
    await nextTick()
    expect(otherPlayerStopped).not.toHaveBeenCalled()

    await toggle.trigger('click')
    expect(video.muted).toBe(false)
    expect(otherPlayerStopped).toHaveBeenCalledTimes(1)

    vi.mocked(video.pause).mockClear()
    otherPlayer.onStart()
    expect(video.pause).toHaveBeenCalled()
  })

  it('stays muted without a sound button where sound cannot be kept', async () => {
    const { wrapper } = await setup(5, true, null)
    const video = await ready(wrapper)

    expect(video.muted).toBe(true)
    expect(wrapper.find('button[aria-pressed]').exists()).toBe(false)
  })
})
