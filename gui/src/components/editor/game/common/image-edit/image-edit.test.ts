import { computed, defineComponent, nextTick, ref } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import * as domUtils from '@/utils/dom'
import { createI18n } from '@/utils/i18n'
import { createRadar } from '@/utils/radar'
import * as imgRendering from '@/utils/img-rendering'
import { fromText } from '@/models/common/file'
import { Backdrop } from '@/models/game/backdrop'
import { Costume } from '@/models/game/costume'
import type { ImageEditComment } from '@/models/game/gen/image-edit'
import { UIConfigProvider } from '@/components/ui'
import ImageEditComments from './ImageEditComments.vue'
import ImageEditInput from './ImageEditInput.vue'
import { prepareAppliedImage } from './ImageEditWorkspace.vue'

function makeImg(name: string, width: number, height: number) {
  return fromText(name, `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"/>`, {
    meta: { imgSize: { width, height } }
  })
}

function mountWithPlugins(component: Parameters<typeof mount>[0], options: Parameters<typeof mount>[1] = {}) {
  const i18n = createI18n({ lang: 'en' })
  const radar = createRadar()
  return mount(component, {
    attachTo: document.body,
    ...options,
    global: {
      plugins: [i18n, radar],
      ...(options.global ?? {})
    }
  })
}

describe('prepareAppliedImage', () => {
  it('preserves display size and proportional pivot when applying a higher-resolution costume image', async () => {
    const costume = new Costume('idle', makeImg('idle.svg', 100, 100), {
      bitmapResolution: 1,
      pivot: { x: 50, y: 80 }
    })
    const edited = makeImg('edited.webp', 512, 512)
    const applied = await prepareAppliedImage(costume, edited)

    expect(applied.bitmapResolution).toBeCloseTo(5.12)
    expect(512 / applied.bitmapResolution).toBeCloseTo(100)
    expect(applied.pivot.x).toBeCloseTo(50)
    expect(applied.pivot.y).toBeCloseTo(80)
  })

  it('preserves display size and centered pivot when applying an edited backdrop image', async () => {
    const backdrop = new Backdrop('forest', makeImg('forest.png', 960, 720), {
      bitmapResolution: 2,
      pivot: { x: 240, y: 180 }
    })
    const edited = makeImg('edited.webp', 1024, 768)
    const applied = await prepareAppliedImage(backdrop, edited)

    expect(1024 / applied.bitmapResolution).toBeCloseTo(480)
    expect(768 / applied.bitmapResolution).toBeCloseTo(360)
    expect(applied.pivot.x).toBeCloseTo(240)
    expect(applied.pivot.y).toBeCloseTo(180)
  })
})

describe('ImageEditInput', () => {
  function mountHarness(initial?: {
    resourceType?: 'costume' | 'backdrop'
    instruction?: string
    comments?: ImageEditComment[]
    commenting?: boolean
    expanded?: boolean
    busy?: boolean
    canReview?: boolean
  }) {
    const onSubmit = vi.fn()
    const instruction = ref(initial?.instruction ?? '')
    const comments = ref<ImageEditComment[]>(initial?.comments ?? [])
    const commenting = ref(initial?.commenting ?? false)
    const expanded = ref(initial?.expanded ?? false)
    const busy = ref(initial?.busy ?? false)
    const canReview = ref(initial?.canReview ?? false)
    const Wrapper = defineComponent({
      components: { ImageEditInput, UIConfigProvider },
      setup() {
        return {
          resourceType: initial?.resourceType ?? 'costume',
          instruction,
          comments,
          commenting,
          expanded,
          busy,
          canReview,
          onSubmit
        }
      },
      template: `
        <UIConfigProvider>
          <div class="outside">Outside</div>
          <ImageEditInput
            v-model:instruction="instruction"
            v-model:comments="comments"
            v-model:commenting="commenting"
            v-model:expanded="expanded"
            :resource-type="resourceType"
            :busy="busy"
            :generating="false"
            :can-review="canReview"
            @submit="onSubmit"
          />
        </UIConfigProvider>
      `
    })
    return {
      wrapper: mountWithPlugins(Wrapper),
      onSubmit,
      state: { instruction, comments, commenting, expanded, busy, canReview }
    }
  }

  it('expands on click, collapses on outside pointerdown while preserving text, and submits when non-empty', async () => {
    const { wrapper, onSubmit, state } = mountHarness()
    const submitBtn = () => wrapper.get('[aria-label="Edit costume submit"]')

    expect(state.expanded.value).toBe(false)
    expect((submitBtn().element as HTMLButtonElement).disabled).toBe(true)

    await wrapper.get('[aria-label="Ai edit entry"]').trigger('click')
    expect(state.expanded.value).toBe(true)

    const textarea = wrapper.get('textarea')
    await textarea.setValue('Add a green scarf')
    expect((submitBtn().element as HTMLButtonElement).disabled).toBe(false)

    // Outside pointerdown collapses while keeping typed instruction
    wrapper.get('.outside').element.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await nextTick()
    expect(state.expanded.value).toBe(false)
    expect(state.instruction.value).toBe('Add a green scarf')
    expect(wrapper.get('[aria-label="Ai edit entry"]').text()).toContain('Add a green scarf')

    // Re-expand and submit
    await wrapper.get('[aria-label="Ai edit entry"]').trigger('click')
    await submitBtn().trigger('click')
    expect(onSubmit).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it('stays expanded when commenting or reviewing and toggles local edit mode cleanly', async () => {
    const { wrapper, state } = mountHarness({ expanded: true })
    const localBtn = wrapper.get('[aria-label="Local edit tool"]')
    expect(localBtn.text()).toContain('Local edit')

    await localBtn.trigger('click')
    expect(state.commenting.value).toBe(true)

    // Outside pointerdown does not collapse while local edit mode is active
    wrapper.get('.outside').element.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await nextTick()
    expect(state.expanded.value).toBe(true)

    // Focusing textarea with 0 comments exits commenting mode
    await wrapper.get('textarea').trigger('focusin')
    expect(state.commenting.value).toBe(false)
    wrapper.unmount()
  })

  it('displays local edit count and exits commenting when the last comment is removed', async () => {
    const { wrapper, state } = mountHarness({
      expanded: true,
      commenting: true,
      comments: [{ id: 'c1', x: 0.5, y: 0.5, content: 'Make brighter' }]
    })
    const localBtn = wrapper.get('[aria-label="Local edit tool"]')
    expect(localBtn.text()).toContain('1 local edit')

    state.comments.value = []
    await nextTick()
    expect(state.commenting.value).toBe(false)
    wrapper.unmount()
  })
})

describe('ImageEditComments', () => {
  it('places a numbered marker on click and saves, updates, and removes its instruction', async () => {
    const fakeImg = { naturalWidth: 200, naturalHeight: 100 } as HTMLImageElement
    vi.spyOn(imgRendering, 'useRenderableImage').mockReturnValue([ref(fakeImg), computed(() => false)] as const)
    vi.spyOn(domUtils, 'useContentSize').mockReturnValue(ref({ width: 400, height: 400 }))

    const comments = ref<ImageEditComment[]>([])
    const Wrapper = defineComponent({
      components: { ImageEditComments, UIConfigProvider },
      setup() {
        const image = makeImg('hero.svg', 200, 100)
        return { comments, image }
      },
      template: `
        <UIConfigProvider>
          <div style="position: relative; width: 400px; height: 400px;">
            <ImageEditComments v-model:comments="comments" :image="image" :visible="true" />
          </div>
        </UIConfigProvider>
      `
    })

    const wrapper = mountWithPlugins(Wrapper)
    expect(wrapper.text()).toContain('Click where you want to make a change')

    const canvas = wrapper.get('[aria-label="Local edit canvas"]')
    vi.spyOn(canvas.element, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 100,
      width: 400,
      height: 200,
      right: 400,
      bottom: 300,
      x: 0,
      y: 100,
      toJSON: () => ({})
    })

    // Click at (100, 150) -> normalized (0.25, 0.25)
    canvas.element.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 100, clientY: 150, detail: 1 }))
    await nextTick()

    const input = document.body.querySelector<HTMLInputElement>('[aria-label="Local edit instruction"]')
    expect(input).not.toBeNull()
    input!.value = 'Change scarf to blue'
    input!.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()

    document.body
      .querySelector<HTMLFormElement>('[aria-label="Local edit form"]')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await nextTick()

    expect(comments.value).toHaveLength(1)
    expect(comments.value[0]).toMatchObject({ x: 0.25, y: 0.25, content: 'Change scarf to blue' })

    // Re-open marker 1, update content, save
    await wrapper.get('[aria-label="Local edit marker"]').trigger('click')
    await nextTick()
    const textarea = document.body.querySelector<HTMLTextAreaElement>('[aria-label="Local edit instruction"]')
    expect(textarea).not.toBeNull()
    textarea!.value = 'Change scarf to gold'
    textarea!.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    document.body
      .querySelector<HTMLFormElement>('[aria-label="Local edit form"]')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await nextTick()
    expect(comments.value[0].content).toBe('Change scarf to gold')

    // Re-open marker 1 and remove it
    await wrapper.get('[aria-label="Local edit marker"]').trigger('click')
    await nextTick()
    document.body.querySelector<HTMLButtonElement>('[aria-label="Remove local edit"]')!.click()
    await nextTick()
    expect(comments.value).toHaveLength(0)

    wrapper.unmount()
    vi.restoreAllMocks()
  })
})
