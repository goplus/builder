import { defineComponent } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ProjectType, Visibility } from '@/apis/project'
import ProjectCreateModal from './ProjectCreateModal.vue'

const mocks = vi.hoisted(() => ({
  addProject: vi.fn(),
  getProject: vi.fn(),
  getProjectRelease: vi.fn(),
  isProjectNameTaken: vi.fn(),
  handledError: null as unknown
}))

vi.mock('@/utils/i18n', () => ({
  useI18n: () => ({
    t: (message: { en: string }) => message.en
  })
}))

vi.mock('@/utils/exception', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/exception')>()),
  useMessageHandle: (fn: (...args: unknown[]) => unknown) => ({
    fn: async (...args: unknown[]) => {
      try {
        await fn(...args)
      } catch (error) {
        mocks.handledError = error
      }
    },
    isLoading: { value: false }
  })
}))

vi.mock('@/stores/user', () => ({
  useSignedIn: () => ({ username: 'alice' })
}))

vi.mock('@/apis/project', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/apis/project')>()),
  addProject: mocks.addProject,
  getProject: mocks.getProject,
  isProjectNameTaken: mocks.isProjectNameTaken
}))

vi.mock('@/apis/project-release', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/apis/project-release')>()),
  getProjectRelease: mocks.getProjectRelease
}))

vi.mock('./config', () => ({
  useProjectConfig: () => ({ defaultFontPreferences: ['default'] })
}))

vi.mock('@/components/ui', () => {
  const Stub = defineComponent({ template: '<div><slot /></div>' })
  const FormStub = defineComponent({
    emits: ['submit'],
    template: '<form @submit.prevent="$emit(\'submit\')"><slot /></form>'
  })
  const TextInputStub = defineComponent({
    props: { value: { type: String, default: '' } },
    emits: ['update:value'],
    template: '<input :value="value" @input="$emit(\'update:value\', $event.target.value)" />'
  })
  return {
    UIButton: Stub,
    UIForm: FormStub,
    UIFormItem: Stub,
    UIFormModal: Stub,
    UITextInput: TextInputStub,
    useForm: (fields: Record<string, [unknown]>) => ({
      value: Object.fromEntries(Object.entries(fields).map(([key, [value]]) => [key, value]))
    })
  }
})

function mountModal(remixSource: string) {
  return mount(ProjectCreateModal, {
    props: {
      remixSource,
      visible: true
    },
    global: {
      directives: { radar: () => {} },
      mocks: { $t: (message: { en: string }) => message.en }
    }
  })
}

describe('ProjectCreateModal remix filtering', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mocks.handledError = null
    mocks.isProjectNameTaken.mockResolvedValue(false)
    mocks.addProject.mockResolvedValue({ owner: 'alice', name: 'My-remix' })
  })

  it('strips generation draft files from the source latest release when remixing a project', async () => {
    mocks.getProject.mockResolvedValue({
      owner: 'bob',
      name: 'Space',
      visibility: Visibility.Public,
      files: {
        'main.spx': 'kodo://workspace-main',
        'assets/sprite-gens/WorkspaceHero/index.json': 'kodo://workspace-draft'
      },
      latestRelease: {
        id: 'rel-1',
        projectFullName: 'bob/Space',
        name: 'v1.0.0',
        description: 'Release',
        files: {
          'main.spx': 'kodo://release-main',
          'assets/index.json': 'kodo://release-index',
          'assets/sprite-gens/Hero/index.json': 'kodo://sprite-draft',
          'assets/backdrop-gens/Sky/index.json': 'kodo://backdrop-draft',
          'gen/assets/sprites/Hero/image.png': 'kodo://gen-media'
        },
        thumbnail: '',
        remixCount: 0,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z'
      }
    })

    const wrapper = mountModal('bob/Space')
    await wrapper.get('input').setValue('My-remix')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(mocks.handledError).toBeNull()
    expect(mocks.getProject).toHaveBeenCalledExactlyOnceWith('bob', 'Space')
    expect(mocks.addProject).toHaveBeenCalledExactlyOnceWith({
      name: 'My-remix',
      displayName: 'My-remix',
      type: ProjectType.Game,
      visibility: Visibility.Private,
      remixSource: 'bob/Space',
      files: {
        'main.spx': 'kodo://release-main',
        'assets/index.json': 'kodo://release-index'
      }
    })
    expect(wrapper.emitted('resolved')).toEqual([['My-remix']])
  })

  it('strips generation draft files when remixing a specific project release', async () => {
    mocks.getProjectRelease.mockResolvedValue({
      id: 'rel-2',
      projectFullName: 'bob/Space',
      name: 'v1.2.0',
      description: 'Specific release',
      files: {
        'main.spx': 'kodo://v1.2.0-main',
        'assets/sprite-gens/Hero/index.json': 'kodo://sprite-draft',
        'gen/sprite-resources/index.json': 'kodo://resource-draft'
      },
      thumbnail: '',
      remixCount: 0,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z'
    })

    const wrapper = mountModal('bob/Space/v1.2.0')
    await wrapper.get('input').setValue('Specific-remix')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(mocks.handledError).toBeNull()
    expect(mocks.getProjectRelease).toHaveBeenCalledExactlyOnceWith('bob', 'Space', 'v1.2.0')
    expect(mocks.addProject).toHaveBeenCalledExactlyOnceWith({
      name: 'Specific-remix',
      displayName: 'Specific-remix',
      type: ProjectType.Game,
      visibility: Visibility.Private,
      remixSource: 'bob/Space/v1.2.0',
      files: {
        'main.spx': 'kodo://v1.2.0-main'
      }
    })
    expect(wrapper.emitted('resolved')).toEqual([['Specific-remix']])
  })
})
