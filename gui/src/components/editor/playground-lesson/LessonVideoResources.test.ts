import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FS } from '@/models/common/fs'
import { File, fromBlob } from '@/models/common/file'
import { Video } from '@/models/playground-lesson/video'
import { cloudFileHelpers } from '@/models/common/cloud/file'
import LessonPlaygroundVideoModal from '@/components/tutorials/playground/LessonPlaygroundVideoModal.vue'
import LessonProjectResourceCard from './LessonProjectResourceCard.vue'
import LessonProjectResourcePreviewModal from './LessonProjectResourcePreviewModal.vue'

enableAutoUnmount(afterEach)

const global = {
  mocks: { $t: (message: { en: string }) => message.en },
  directives: { radar: () => {} },
  stubs: {
    UIModalDialog: { name: 'UIModalDialog', props: ['visible'], template: '<div v-if="visible"><slot /></div>' },
    UITooltip: { template: '<slot name="trigger" />' },
    UIModalClose: true,
    UIIcon: true,
    UIDropdown: true,
    UIMenu: true,
    UIMenuGroup: true,
    UIMenuItem: true,
    CodeView: true,
    CopyButton: true
  }
}

beforeEach(() => {
  cloudFileHelpers.setConfig({ baseUrl: 'https://example.com', bucket: 'bucket' })
})

afterEach(() => vi.restoreAllMocks())

function remoteVideo() {
  return new Video(
    new FS(),
    'lesson',
    new File('lesson.mp4', () => new Promise(() => {}), {
      meta: { universalUrl: 'https://example.com/lesson.mp4' }
    })
  )
}

describe('Lesson video resources', () => {
  it.each([null, { width: 1080, height: 1920 }, { width: 640, height: 480 }])(
    'uses optional dimensions in both previews: %j',
    async (dimensions) => {
      const resource = remoteVideo()
      if (dimensions != null) resource.setDimensions(dimensions.width, dimensions.height)
      const preview = mount(LessonProjectResourcePreviewModal, { props: { visible: true, resource }, global })
      const player = mount(LessonPlaygroundVideoModal, {
        props: { visible: true, video: resource, buttonText: null },
        global
      })
      await flushPromises()
      const ratio = dimensions == null ? 16 / 9 : dimensions.width / dimensions.height
      expect(parseFloat(preview.get('video').element.parentElement!.style.aspectRatio)).toBe(ratio)
      expect(parseFloat(player.get('video').element.parentElement!.style.aspectRatio)).toBe(ratio)
      expect(preview.getComponent({ name: 'UIModalDialog' }).vm.$attrs.style).toEqual({
        width: 'fit-content',
        maxWidth: 'min(960px, 100%)'
      })
      expect(player.getComponent({ name: 'UIModalDialog' }).vm.$attrs.style).toEqual({
        width: 'fit-content',
        maxWidth: 'min(960px, 100%)'
      })
    }
  )

  it('loads card thumbnails progressively with CORS and metadata preload', async () => {
    const wrapper = mount(LessonProjectResourceCard, { props: { resource: remoteVideo() }, global })
    await flushPromises()
    expect(wrapper.get('video').attributes()).toMatchObject({
      src: 'https://example.com/lesson.mp4#t=0.1',
      crossorigin: 'anonymous',
      preload: 'metadata'
    })
  })

  it('loads and releases unsaved video sources in the editor preview', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:unsaved')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    const resource = new Video(new FS(), 'local', fromBlob('local.mp4', new Blob(['video'], { type: 'video/mp4' })))
    const wrapper = mount(LessonProjectResourcePreviewModal, { props: { visible: false, resource }, global })
    await wrapper.setProps({ visible: true })
    await flushPromises()
    const video = wrapper.get('video')
    expect(video.attributes('src')).toBe('blob:unsaved')
    expect(video.attributes('crossorigin')).toBe('anonymous')
    await wrapper.setProps({ visible: false })
    expect(wrapper.find('video').exists()).toBe(false)
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:unsaved')
  })

  it('uses native controls for the remote resource preview', async () => {
    const wrapper = mount(LessonProjectResourcePreviewModal, {
      props: { visible: true, resource: remoteVideo() },
      global
    })
    await flushPromises()
    expect(wrapper.get('video').attributes()).toMatchObject({
      src: 'https://example.com/lesson.mp4',
      crossorigin: 'anonymous',
      controls: '',
      autoplay: ''
    })
  })
})
