import { defineComponent } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Visibility } from '@/apis/common'
import type { GameProject } from '@/models/game/project'
import { Editing } from '@/components/editor/common/editing'
import ProjectPublishModal from './ProjectPublishModal.vue'

const mocks = vi.hoisted(() => ({
  createProjectRelease: vi.fn(),
  updateProject: vi.fn(),
  save: vi.fn(),
  usesAI: vi.fn(),
  handledError: null as unknown
}))

vi.mock('dayjs', () => ({
  default: () => ({
    tz: () => ({
      format: () => '20260803000000'
    })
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

vi.mock('@/utils/i18n', () => ({
  useI18n: () => ({
    t: (message: { en: string }) => message.en
  })
}))

vi.mock('@/utils/img-rendering', () => ({
  useRenderableImageUrl: () => ['', false]
}))

vi.mock('@/models/game/project', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/models/game/project')>()),
  isProjectUsingAIInteraction: mocks.usesAI
}))

vi.mock('@/apis/project', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/apis/project')>()),
  updateProject: mocks.updateProject
}))

vi.mock('@/apis/project-release', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/apis/project-release')>()),
  createProjectRelease: mocks.createProjectRelease
}))

vi.mock('@/models/common/cloud', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/models/common/cloud')>()),
  cloudHelpers: { save: mocks.save }
}))

vi.mock('@/components/ui', () => {
  const Stub = defineComponent({ template: '<div><slot /></div>' })
  const FormStub = defineComponent({
    emits: ['submit'],
    template: '<form @submit.prevent="$emit(\'submit\')"><slot /></form>'
  })
  const TextInputStub = defineComponent({
    props: {
      value: { type: String, default: '' },
      type: { type: String, default: 'text' }
    },
    emits: ['update:value'],
    template:
      '<textarea v-if="type === \'textarea\'" :value="value" @input="$emit(\'update:value\', $event.target.value)" /><input v-else :value="value" @input="$emit(\'update:value\', $event.target.value)" />'
  })
  return {
    UIButton: Stub,
    UIForm: FormStub,
    UIFormItem: Stub,
    UIFormModal: Stub,
    UIImg: Stub,
    UITextInput: TextInputStub,
    useForm: (fields: Record<string, [unknown]>) => ({
      value: Object.fromEntries(Object.entries(fields).map(([key, [value]]) => [key, value]))
    })
  }
})

function makeProject() {
  const project = {
    owner: 'alice',
    name: 'project',
    displayName: 'Project',
    description: 'Old description',
    instructions: 'Old instructions',
    thumbnail: null,
    visibility: Visibility.Private,
    revision: 6,
    releaseCount: 2,
    getSignal: () => new AbortController().signal,
    ensureAIDescription: vi.fn(),
    export: vi.fn().mockResolvedValue({ metadata: {}, files: {} }),
    setMetadata: vi.fn((metadata: Record<string, unknown>) => {
      Object.assign(project, metadata)
    })
  }
  return project as unknown as GameProject
}

function mountModal(project: GameProject, inEditor = true) {
  const editing = inEditor
    ? new Editing(
        Object.assign(Object.create(project), { export: vi.fn().mockResolvedValue({ metadata: {}, files: {} }) }),
        { load: vi.fn(), save: vi.fn() },
        { load: vi.fn(), save: vi.fn(), clear: vi.fn() },
        () => true,
        { username: 'alice' },
        { confirmOpenTargetWithAnotherInCache: vi.fn(), confirmDiscardStaleCache: vi.fn(), openProject: vi.fn() }
      )
    : undefined
  const writeToCloud = editing == null ? null : vi.spyOn(editing, 'writeToCloud')
  const exportProject = editing == null ? null : vi.mocked(editing.project.export)
  const wrapper = mount(ProjectPublishModal, {
    props: {
      project,
      editing,
      visible: true
    },
    global: {
      directives: {
        radar: () => {}
      },
      mocks: {
        $t: (message: { en: string }) => message.en
      }
    }
  })
  return { wrapper, writeToCloud, exportProject }
}

describe('ProjectPublishModal', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mocks.handledError = null
    mocks.usesAI.mockReturnValue(false)
    mocks.save.mockResolvedValue({
      metadata: {
        owner: 'alice',
        name: 'project',
        revision: 7,
        visibility: Visibility.Private
      },
      files: {}
    })
    mocks.updateProject.mockResolvedValue({
      owner: 'alice',
      name: 'project',
      revision: 8,
      visibility: Visibility.Public,
      description: 'Old description',
      instructions: 'Old instructions'
    })
    mocks.createProjectRelease.mockResolvedValue({ name: 'v1.0.0', projectRevision: 9 })
  })

  it.each([true, false])('publishes the exported snapshot and submitted metadata (in editor: %s)', async (inEditor) => {
    mocks.usesAI.mockReturnValue(true)
    const project = makeProject()
    const serialized = {
      metadata: { revision: 6, visibility: Visibility.Private, aiDescription: 'Updated AI description' },
      files: {}
    }
    const editorSerialized = {
      ...serialized,
      files: { 'assets/sprite-gens/Hero/index.json': {} as any }
    }
    const { wrapper, writeToCloud, exportProject } = mountModal(project, inEditor)
    const [releaseDescription, projectDescription] = wrapper.findAll('textarea')
    if (exportProject != null) {
      exportProject.mockImplementation(async () => {
        await projectDescription.setValue('Unsubmitted description')
        return editorSerialized
      })
    } else {
      vi.mocked(project.export).mockImplementation(async () => {
        await projectDescription.setValue('Unsubmitted description')
        return serialized
      })
    }

    await releaseDescription.setValue('Release notes')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(project.ensureAIDescription).toHaveBeenCalledExactlyOnceWith(true, expect.any(AbortSignal))
    expect(project.ensureAIDescription).toHaveBeenCalledBefore(mocks.save)
    if (writeToCloud != null) {
      expect(writeToCloud).toHaveBeenCalledTimes(1)
      expect(project.ensureAIDescription).toHaveBeenCalledBefore(writeToCloud)
      expect(writeToCloud).toHaveBeenCalledBefore(mocks.save)
      expect(exportProject).toHaveBeenCalledExactlyOnceWith(expect.any(AbortSignal))
      expect(project.export).not.toHaveBeenCalled()
    } else {
      expect(project.export).toHaveBeenCalledExactlyOnceWith(expect.any(AbortSignal))
    }
    expect(mocks.save).toHaveBeenCalledExactlyOnceWith(inEditor ? editorSerialized : serialized)
    expect(mocks.save).toHaveBeenCalledBefore(mocks.updateProject)
    expect(mocks.updateProject).toHaveBeenCalledExactlyOnceWith('alice', 'project', {
      visibility: Visibility.Public,
      description: 'Old description',
      instructions: 'Old instructions',
      expectedRevision: 7
    })
    expect(mocks.updateProject).toHaveBeenCalledBefore(mocks.createProjectRelease)
    expect(mocks.createProjectRelease).toHaveBeenCalledWith('alice', 'project', {
      name: expect.stringMatching(/^v0\.0\.0\+/),
      description: 'Release notes',
      expectedProjectRevision: 8
    })
    expect(project.revision).toBe(9)
    expect(wrapper.emitted('resolved')).toHaveLength(1)
  })

  it('keeps the saved file revision when the metadata patch fails', async () => {
    const project = makeProject()
    const { wrapper } = mountModal(project)
    const error = new Error('metadata update failed')
    mocks.updateProject.mockRejectedValue(error)

    await wrapper.get('textarea').setValue('Release notes')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(mocks.handledError).toBe(error)
    expect(project.revision).toBe(7)
    expect(project.visibility).toBe(Visibility.Private)
    expect(mocks.createProjectRelease).not.toHaveBeenCalled()
    expect(wrapper.emitted('resolved')).toBeUndefined()
  })

  it('keeps the project public and the modal open when release creation fails', async () => {
    const project = makeProject()
    const { wrapper } = mountModal(project)
    const error = new Error('release failed')
    mocks.createProjectRelease.mockRejectedValue(error)

    await wrapper.get('textarea').setValue('Release notes')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(mocks.handledError).toBe(error)
    expect(project.visibility).toBe(Visibility.Public)
    expect(project.revision).toBe(8)
    expect(wrapper.emitted('resolved')).toBeUndefined()
  })
})
