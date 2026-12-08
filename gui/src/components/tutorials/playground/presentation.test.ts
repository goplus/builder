import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createRadar } from '@/utils/radar'
import { File } from '@/models/common/file'
import { cloudHelpers } from '@/models/common/cloud'
import { Video } from '@/models/tutorial/video'

import CoursePlaygroundMessageModal from './CoursePlaygroundMessageModal.vue'
import CoursePlaygroundVideoModal from './CoursePlaygroundVideoModal.vue'

const globalOptions = {
  mocks: { $t: (message: { en: string }) => message.en },
  directives: { radar: () => {} },
  stubs: {
    UIModal: {
      name: 'UIModal',
      props: ['visible', 'maskClosable', 'closeOnEsc'],
      template: '<div v-if="visible"><slot /></div>'
    },
    UIButton: { template: '<button><slot /></button>' },
    UITooltip: {
      name: 'UITooltip',
      props: ['visible'],
      emits: ['update:visible'],
      template:
        '<div @mouseleave="$emit(\'update:visible\', false)"><slot name="trigger" /><slot v-if="visible" /></div>'
    },
    UIError: { props: ['retry'], template: '<div><slot /><button @click="retry">Retry</button></div>' },
    UILoading: true,
    UIIcon: true
  }
}
const wrappers: VueWrapper[] = []

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
})

afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

function mountVideo(visible = true, lang: 'en' | 'zh' = 'en') {
  const file = new File('lesson.mp4', async () => new ArrayBuffer(0), { type: 'video/mp4' })
  vi.spyOn(cloudHelpers, 'getFileWebUrl').mockResolvedValue('https://example.com/lesson.mp4')
  const wrapper = mount(CoursePlaygroundVideoModal, {
    attachTo: document.body,
    props: { visible, buttonText: null, video: new Video('lesson', file) },
    global: {
      ...globalOptions,
      directives: {},
      plugins: [createRadar()],
      mocks: { $t: (message: { en: string; zh: string }) => message[lang] }
    }
  })
  wrappers.push(wrapper)
  return { wrapper }
}

describe('Course presentation', () => {
  it.each([
    { kind: 'prelude', lang: 'en', label: 'Start' },
    { kind: 'prelude', lang: 'zh', label: '开始' },
    { kind: 'message', lang: 'en', label: 'Continue' },
    { kind: 'message', lang: 'zh', label: '继续' }
  ] as const)('renders $kind Markdown and waits for $label confirmation', async ({ kind, lang, label }) => {
    const wrapper = mount(CoursePlaygroundMessageModal, {
      props: { visible: true, kind, buttonText: null, contents: ['**Goal**: use `stepTo`'] },
      global: { ...globalOptions, mocks: { $t: (message: { en: string; zh: string }) => message[lang] } }
    })
    wrappers.push(wrapper)
    expect(wrapper.find('button').text()).toBe(label)
    expect(wrapper.find('strong').text()).toBe('Goal')
    expect(wrapper.find('code').text()).toBe('stepTo')
    expect(wrapper.emitted('resolved')).toBeUndefined()
    await wrapper.find('button').trigger('click')
    expect(wrapper.emitted('resolved')).toHaveLength(1)
  })

  it.each([
    { buttonText: null, label: 'Start' },
    { buttonText: 'Begin lesson', label: 'Begin lesson' }
  ])('keeps prelude pages in one modal with $label on the last page', async ({ buttonText, label }) => {
    const wrapper = mount(CoursePlaygroundMessageModal, {
      props: { visible: true, kind: 'prelude', contents: ['First', 'Second'], buttonText },
      global: globalOptions
    })
    wrappers.push(wrapper)
    const modal = wrapper.findComponent({ name: 'UIModal' })
    const surface = wrapper.element
    expect(modal.props()).toMatchObject({ closeOnEsc: false, maskClosable: false })
    expect(wrapper.find('button').text()).toBe('Next')
    expect(wrapper.text()).toContain('First')
    const scroll = wrapper.find('.overflow-y-auto').element
    scroll.scrollTop = 100
    await wrapper.find('button').trigger('click')
    expect(wrapper.element).toBe(surface)
    expect(wrapper.emitted('resolved')).toBeUndefined()
    expect(wrapper.text()).toContain('Second')
    expect(scroll.scrollTop).toBe(0)
    expect(wrapper.find('button').text()).toBe(label)
    await wrapper.find('button').trigger('click')
    expect(wrapper.emitted('resolved')).toHaveLength(1)
  })

  it('supports a video handoff label without ending on video completion', async () => {
    const { wrapper } = mountVideo()
    await wrapper.setProps({ buttonText: 'Start' })
    await flushPromises()
    expect(wrapper.findComponent({ name: 'UIModal' }).props()).toMatchObject({ closeOnEsc: false, maskClosable: false })
    await wrapper.find('video').trigger('ended')
    expect(wrapper.emitted('resolved')).toBeUndefined()
    expect(wrapper.findAll('button').at(-1)!.text()).toBe('Start')
    await wrapper.findAll('button').at(-1)!.trigger('click')
    expect(wrapper.emitted('resolved')).toHaveLength(1)
  })

  it('keeps an ended video open for replay and resolves only on Continue', async () => {
    const { wrapper } = mountVideo()
    await flushPromises()
    expect(wrapper.findAll('button').at(-1)!.text()).toBe('Continue')
    await wrapper.find('video').trigger('playing')
    await wrapper.find('video').trigger('ended')
    expect(wrapper.emitted('resolved')).toBeUndefined()
    await wrapper.find('button[aria-label="Play video"]').trigger('click')
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledOnce()
    expect(wrapper.emitted('resolved')).toBeUndefined()
    await wrapper.findAll('button').at(-1)!.trigger('click')
    expect(wrapper.emitted('resolved')).toHaveLength(1)
    expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled()
  })

  it('aborts video loading and pauses playback when unmounted', async () => {
    const { wrapper } = mountVideo()
    await flushPromises()
    const signal = vi.mocked(cloudHelpers.getFileWebUrl).mock.calls[0][1] as AbortSignal
    wrapper.unmount()
    wrappers.splice(wrappers.indexOf(wrapper), 1)
    expect(signal.aborted).toBe(true)
    expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled()
    expect(wrapper.emitted('resolved')).toBeUndefined()
  })

  it('keeps loading over remote media until a video frame reaches the compositor', async () => {
    let startPlayback!: () => void
    const playback = new Promise<void>((resolve) => (startPlayback = resolve))
    vi.mocked(HTMLMediaElement.prototype.play).mockReturnValueOnce(playback)
    const { wrapper } = mountVideo(false)
    await wrapper.setProps({ visible: true })
    await flushPromises()
    const video = wrapper.get('video')
    let presentFrame!: () => void
    Object.defineProperty(video.element, 'requestVideoFrameCallback', {
      value: (callback: () => void) => (presentFrame = callback)
    })
    expect(video.attributes('src')).toBe('https://example.com/lesson.mp4')
    expect(video.attributes('crossorigin')).toBe('anonymous')
    expect(wrapper.findComponent({ name: 'UILoading' }).exists()).toBe(true)
    expect(wrapper.find('button[aria-label="Play video"]').exists()).toBe(false)
    await video.trigger('loadeddata')
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledOnce()
    expect(wrapper.findComponent({ name: 'UILoading' }).exists()).toBe(true)
    expect(wrapper.find('button[aria-label="Play video"]').exists()).toBe(false)
    await video.trigger('playing')
    startPlayback()
    await flushPromises()
    expect(wrapper.findComponent({ name: 'UILoading' }).exists()).toBe(true)
    expect(wrapper.find('button[aria-label="Play video"]').exists()).toBe(false)
    presentFrame()
    await flushPromises()
    expect(wrapper.findComponent({ name: 'UILoading' }).exists()).toBe(false)
  })

  it('offers manual playback when autoplay is blocked', async () => {
    vi.mocked(HTMLMediaElement.prototype.play).mockRejectedValueOnce(new Error('Autoplay blocked'))
    const { wrapper } = mountVideo()
    await flushPromises()
    await wrapper.find('video').trigger('loadeddata')
    await flushPromises()
    expect(wrapper.findComponent({ name: 'UILoading' }).exists()).toBe(false)
    expect(wrapper.find('button[aria-label="Play video"]').exists()).toBe(true)
    await wrapper.find('button[aria-label="Play video"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('button[aria-label="Play video"]').exists()).toBe(false)
    expect(wrapper.emitted('resolved')).toBeUndefined()
  })

  it.each([
    { lang: 'en', soundOn: 'Turn sound on', soundOff: 'Turn sound off', play: 'Play video' },
    { lang: 'zh', soundOn: '打开声音', soundOff: '关闭声音', play: '播放视频' }
  ] as const)('keeps $lang video labels in sync with sound state and preserves it for replay', async (labels) => {
    const { wrapper } = mountVideo(true, labels.lang)
    await flushPromises()
    const video = wrapper.find('video')
    await wrapper.get(`button[aria-label="${labels.soundOff}"]`).trigger('click')
    expect(video.element.muted).toBe(true)
    expect(wrapper.get(`button[aria-label="${labels.soundOn}"]`).attributes('aria-pressed')).toBe('false')
    await video.trigger('playing')
    await video.trigger('ended')
    await wrapper.get(`button[aria-label="${labels.play}"]`).trigger('click')
    expect(video.element.muted).toBe(true)
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledOnce()
    await wrapper.get(`button[aria-label="${labels.soundOn}"]`).trigger('click')
    expect(video.element.muted).toBe(false)
    expect(wrapper.get(`button[aria-label="${labels.soundOff}"]`).attributes('aria-pressed')).toBe('true')
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledOnce()
    expect(wrapper.emitted('resolved')).toBeUndefined()
  })

  it.each([
    { lang: 'en', on: 'Sound is on', off: 'Sound is off' },
    { lang: 'zh', on: '声音已开启', off: '声音已关闭' }
  ] as const)('describes the $lang sound state on focus and hover without interrupting playback', async (labels) => {
    const { wrapper } = mountVideo(true, labels.lang)
    await flushPromises()
    const sound = wrapper.get('button[aria-pressed]')
    const tooltip = wrapper.getComponent({ name: 'UITooltip' })
    await wrapper.get('video').trigger('loadeddata')
    await wrapper.get('video').trigger('playing')
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledOnce()
    expect(sound.text()).toBe('')
    expect(wrapper.find('[role="tooltip"]').exists()).toBe(false)
    // Opening the modal can focus this button without any keyboard navigation.
    await sound.trigger('focus')
    expect(wrapper.find('[role="tooltip"]').exists()).toBe(false)
    await sound.trigger('blur')
    await wrapper.getComponent({ name: 'UIModal' }).trigger('keydown', { key: 'Tab' })
    await sound.trigger('focus')
    expect(wrapper.get('[role="tooltip"]').text()).toBe(labels.on)
    expect(sound.attributes('aria-describedby')).toBe(wrapper.get('[role="tooltip"]').attributes('id'))
    await sound.trigger('click')
    expect(wrapper.get('[role="tooltip"]').text()).toBe(labels.off)
    expect(wrapper.get('video').element.muted).toBe(true)
    await sound.trigger('mouseenter')
    await sound.trigger('blur')
    expect(wrapper.get('[role="tooltip"]').text()).toBe(labels.off)
    await sound.trigger('keydown', { key: 'Escape' })
    expect(wrapper.find('[role="tooltip"]').exists()).toBe(false)
    expect(sound.attributes('aria-describedby')).toBeUndefined()
    await tooltip.trigger('mouseleave')
    await sound.trigger('mouseenter')
    expect(wrapper.get('[role="tooltip"]').text()).toBe(labels.off)
    await tooltip.trigger('mouseleave')
    expect(wrapper.find('[role="tooltip"]').exists()).toBe(false)
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledOnce()
    expect(HTMLMediaElement.prototype.pause).not.toHaveBeenCalled()
    expect(wrapper.emitted('resolved')).toBeUndefined()
  })

  it.each([false, true])('keeps the tooltip open after pointer exit only for keyboard focus: %s', async (keyboard) => {
    const { wrapper } = mountVideo()
    await flushPromises()
    const sound = wrapper.get('button[aria-pressed]')
    const tooltip = wrapper.getComponent({ name: 'UITooltip' })
    await sound.trigger('mouseenter')
    if (keyboard) await wrapper.getComponent({ name: 'UIModal' }).trigger('keydown', { key: 'Tab' })
    else await sound.trigger('pointerdown')
    await sound.trigger('focus')
    await sound.trigger('click')
    await sound.trigger('mouseleave')
    await tooltip.trigger('mouseleave')
    expect(wrapper.find('[role="tooltip"]').exists()).toBe(keyboard)
    expect(wrapper.get('video').element.muted).toBe(true)
  })

  it('reserves footer space when controls or the dialog cannot fit, and restores the row on resize', async () => {
    const observers: TestResizeObserver[] = []
    class TestResizeObserver {
      targets = new Set<Element>()
      constructor(public callback: ResizeObserverCallback) {
        observers.push(this)
      }
      observe(target: Element) {
        this.targets.add(target)
      }
      disconnect() {
        this.targets.clear()
      }
    }
    vi.stubGlobal('ResizeObserver', TestResizeObserver)
    vi.stubGlobal('innerHeight', 900)
    const { wrapper } = mountVideo()
    await flushPromises()
    const content = wrapper.get('.course-video-content')
    const action = wrapper.get('button[aria-label="Course continue"]')
    const sound = wrapper.get('button[aria-pressed]')
    const observer = observers.at(-1)!
    expect(observer.targets).toEqual(new Set([content.element, action.element, sound.element]))
    expect(observers.slice(0, -1).every((previous) => previous.targets.size === 0)).toBe(true)

    async function resize(width: number, height: number, actionWidth: number, soundWidth = 40) {
      const entries = [
        { target: content.element, contentRect: { width, height } },
        { target: action.element, borderBoxSize: [{ inlineSize: actionWidth }] },
        { target: sound.element, borderBoxSize: [{ inlineSize: soundWidth }] }
      ] as unknown as ResizeObserverEntry[]
      observer.callback(entries, observer as unknown as ResizeObserver)
      await flushPromises()
    }

    await resize(320, 240, 80)
    expect(content.classes()).not.toContain('separate-sound-row')
    await resize(160, 240, 80)
    expect(content.classes()).toContain('separate-sound-row')
    await resize(320, 240, 80)
    expect(content.classes()).not.toContain('separate-sound-row')
    await resize(320, 240, 240)
    expect(content.classes()).toContain('separate-sound-row')
    await resize(320, 240, 80, 120)
    expect(content.classes()).toContain('separate-sound-row')
    await resize(320, 240, 80)
    expect(content.classes()).not.toContain('separate-sound-row')

    vi.stubGlobal('innerHeight', 400)
    window.dispatchEvent(new Event('resize'))
    await resize(320, 320, 80)
    expect(content.classes()).not.toContain('separate-sound-row')
    await resize(320, 321, 80)
    expect(content.classes()).toContain('separate-sound-row')
    vi.stubGlobal('innerHeight', 600)
    window.dispatchEvent(new Event('resize'))
    await flushPromises()
    expect(content.classes()).not.toContain('separate-sound-row')
    wrapper.unmount()
    wrappers.splice(wrappers.indexOf(wrapper), 1)
    expect(observer.targets.size).toBe(0)
  })

  it('shows a media error while allowing the learner to close the video', async () => {
    const { wrapper } = mountVideo()
    await flushPromises()
    await wrapper.find('video').trigger('error')
    expect(wrapper.text()).toContain('Failed to play the Course video')
    await wrapper.findAll('button').at(-1)!.trigger('click')
    expect(wrapper.emitted('resolved')).toHaveLength(1)
  })

  it('lets the component retry a failed native source and resolve the URL again', async () => {
    const { wrapper } = mountVideo()
    await flushPromises()
    await wrapper.get('video').trigger('error')
    expect(wrapper.find('video').exists()).toBe(false)
    vi.mocked(cloudHelpers.getFileWebUrl).mockResolvedValueOnce('https://example.com/retried.mp4')
    await wrapper.get('button').trigger('click')
    await flushPromises()
    expect(wrapper.get('video').attributes('src')).toBe('https://example.com/retried.mp4')
    expect(wrapper.findComponent({ name: 'UILoading' }).exists()).toBe(true)
    expect(wrapper.find('button[aria-label="Play video"]').exists()).toBe(false)
    expect(cloudHelpers.getFileWebUrl).toHaveBeenCalledTimes(2)
    await wrapper.get('video').trigger('loadeddata')
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledOnce()
  })

  it('shows and retries URL acquisition failures without a media element', async () => {
    vi.spyOn(cloudHelpers, 'getFileWebUrl')
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce('https://example.com/retried.mp4')
    const file = new File('lesson.mp4', async () => new ArrayBuffer(0))
    const wrapper = mount(CoursePlaygroundVideoModal, {
      props: { visible: true, buttonText: null, video: new Video('lesson', file) },
      global: globalOptions
    })
    wrappers.push(wrapper)
    await flushPromises()
    expect(wrapper.text()).toContain('Failed to play the Course video')
    await wrapper.get('button').trigger('click')
    await flushPromises()
    expect(wrapper.get('video').attributes('src')).toBe('https://example.com/retried.mp4')
  })
})
