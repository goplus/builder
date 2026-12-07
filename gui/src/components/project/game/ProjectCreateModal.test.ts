import { defineComponent } from 'vue'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ProjectType, Visibility } from '@/apis/project'
import type { ProjectSerialized } from '@/models/project'
import ProjectCreateModal from './ProjectCreateModal.vue'

const mocks = vi.hoisted(() => ({
  createDefaultProject: vi.fn(),
  addProject: vi.fn(),
  save: vi.fn()
}))

vi.mock('./default-project', () => ({ createDefaultProject: mocks.createDefaultProject }))
vi.mock('./config', () => ({ useProjectConfig: () => ({ defaultFontPreferences: ['sans-serif'] }) }))
vi.mock('@/stores/user', () => ({ useSignedIn: () => ({ username: 'alice' }) }))
vi.mock('@/utils/i18n', () => ({ useI18n: () => ({ t: (message: { en: string }) => message.en }) }))
vi.mock('@/utils/exception', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/exception')>()),
  useMessageHandle: (fn: () => Promise<unknown>) => ({ fn, isLoading: { value: false } })
}))
vi.mock('@/apis/project', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/apis/project')>()),
  addProject: mocks.addProject,
  isProjectNameTaken: vi.fn().mockResolvedValue(false)
}))
vi.mock('@/models/common/cloud', () => ({ cloudHelpers: { save: mocks.save } }))
vi.mock('@/components/ui', () => {
  const Stub = defineComponent({ template: '<div><slot /></div>' })
  return {
    UIButton: defineComponent({ template: '<button><slot /></button>' }),
    UIForm: defineComponent({
      emits: ['submit'],
      template: '<form @submit.prevent="$emit(\'submit\')"><slot /></form>'
    }),
    UIFormItem: Stub,
    UIFormModal: Stub,
    UITextInput: defineComponent({
      props: { value: { type: String, default: '' } },
      emits: ['update:value'],
      template: '<input :value="value" @input="$emit(\'update:value\', $event.target.value)" />'
    }),
    useForm: (fields: Record<string, [unknown]>) => ({
      value: Object.fromEntries(Object.entries(fields).map(([key, [value]]) => [key, value]))
    })
  }
})

const wrappers: VueWrapper[] = []
afterEach(() => wrappers.splice(0).forEach((wrapper) => wrapper.unmount()))

function mountModal(props: { remixSource?: string; sourceProject?: ProjectSerialized } = {}) {
  const wrapper = mount(ProjectCreateModal, {
    props: { visible: true, ...props },
    global: {
      directives: { radar: {} },
      mocks: { $t: (message: { en: string }) => message.en }
    }
  })
  wrappers.push(wrapper)
  return wrapper
}

async function submit(wrapper: VueWrapper) {
  await wrapper.get('input').setValue('NewProject')
  await wrapper.get('form').trigger('submit')
  await flushPromises()
}

describe('ProjectCreateModal templates', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.createDefaultProject.mockResolvedValue({
      setDisplayName: vi.fn(),
      setVisibility: vi.fn(),
      export: vi.fn().mockResolvedValue({ files: {}, metadata: {} }),
      setMetadata: vi.fn()
    })
    mocks.save.mockResolvedValue({ metadata: {}, files: {} })
  })

  it('uses the classic viewport by default for new projects', async () => {
    const wrapper = mountModal()
    const templates = wrapper.findAll('button[aria-pressed]')
    expect(templates).toHaveLength(3)
    expect(templates.map((button) => button.attributes('aria-pressed'))).toEqual(['true', 'false', 'false'])

    await submit(wrapper)

    expect(mocks.createDefaultProject).toHaveBeenCalledWith('alice', 'NewProject', ['sans-serif'], {
      width: 480,
      height: 360
    })
    expect(wrapper.emitted('resolved')).toEqual([['NewProject']])
  })

  it.each([
    ['Landscape 16:9', { width: 545, height: 307 }],
    ['Portrait 9:16', { width: 307, height: 545 }]
  ])('creates a new project using the selected %s viewport', async (label, viewportSize) => {
    const wrapper = mountModal()
    const selected = wrapper.findAll('button[aria-pressed]').find((button) => button.text() === label)
    if (selected == null) throw new Error(`Missing template: ${label}`)
    await selected.trigger('click')
    expect(selected.attributes('aria-pressed')).toBe('true')

    await submit(wrapper)

    expect(mocks.createDefaultProject).toHaveBeenCalledWith('alice', 'NewProject', ['sans-serif'], viewportSize)
  })

  it('does not change the server-side remix flow', async () => {
    const wrapper = mountModal({ remixSource: 'bob/Original' })
    expect(wrapper.findAll('button[aria-pressed]')).toHaveLength(0)

    await submit(wrapper)

    expect(mocks.createDefaultProject).not.toHaveBeenCalled()
    expect(mocks.addProject).toHaveBeenCalledWith({
      name: 'NewProject',
      displayName: 'NewProject',
      type: ProjectType.Game,
      visibility: Visibility.Private,
      remixSource: 'bob/Original'
    })
  })

  it('preserves the serialized source when saving a local project as a new project', async () => {
    const sourceProject = {
      files: { 'index.json': { name: 'index.json' } },
      metadata: { type: ProjectType.Game, thumbnail: null }
    } as unknown as ProjectSerialized
    const wrapper = mountModal({ sourceProject })
    expect(wrapper.findAll('button[aria-pressed]')).toHaveLength(0)

    await submit(wrapper)

    expect(mocks.createDefaultProject).not.toHaveBeenCalled()
    expect(mocks.save).toHaveBeenCalledWith({
      files: sourceProject.files,
      metadata: {
        owner: 'alice',
        name: 'NewProject',
        displayName: 'NewProject',
        type: ProjectType.Game,
        visibility: Visibility.Private,
        thumbnail: null
      }
    })
  })
})
