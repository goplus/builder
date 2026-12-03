import { defineComponent, shallowRef } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import Mutex from '@/utils/mutex'
import { Visibility } from '@/apis/common'
import { ProjectType } from '@/apis/project'
import { fromText, type Files } from '@/models/common/file'
import type { IProject, PartialMetadata, ProjectSerialized } from '@/models/project'
import type { SpxProject } from '@/models/spx/project'
import { Editing } from '@/components/editor/editing'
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

vi.mock('@/utils/project', () => ({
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
  const gameFile = fromText('main.spx', 'onStart => {}')
  const project = {
    type: ProjectType.Game,
    mutex: new Mutex(),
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
    exportFiles: vi.fn(() => ({ 'main.spx': gameFile })),
    export: vi.fn().mockResolvedValue({
      metadata: { revision: 6, visibility: Visibility.Private },
      files: { 'main.spx': gameFile }
    }),
    setMetadata: vi.fn((metadata: PartialMetadata) => {
      Object.assign(project, metadata)
    })
  }
  return project as unknown as SpxProject
}

function makeEditorProject(project: SpxProject, genFiles: Files) {
  const filesRef = shallowRef<Files>({ ...project.exportFiles(), ...genFiles })
  const composed: IProject = {
    get type() {
      return project.type
    },
    get mutex() {
      return project.mutex
    },
    get owner() {
      return project.owner
    },
    get name() {
      return project.name
    },
    get revision() {
      return project.revision
    },
    setMetadata(metadata: PartialMetadata) {
      project.setMetadata(metadata)
    },
    async loadFiles() {},
    exportFiles() {
      return filesRef.value
    },
    async load() {},
    async export(signal?: AbortSignal): Promise<ProjectSerialized> {
      const { metadata, files } = await project.export(signal)
      return { metadata, files: { ...files, ...genFiles } }
    }
  }
  return {
    composed,
    markDirty(nextFiles: Files) {
      filesRef.value = { ...filesRef.value, ...nextFiles }
    }
  }
}

function mountModal(project: SpxProject, inEditor = true, genFiles: Files = {}) {
  const editorProject = inEditor ? makeEditorProject(project, genFiles) : null
  const editing =
    editorProject == null
      ? undefined
      : new Editing(
          editorProject.composed,
          { load: vi.fn(), save: mocks.save },
          { load: vi.fn(), save: vi.fn(), clear: vi.fn() },
          () => true,
          { username: 'alice' }
        )
  const writeToCloud = editing == null ? null : vi.spyOn(editing, 'writeToCloud')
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
  return { wrapper, editing, editorProject, writeToCloud }
}

describe('ProjectPublishModal', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mocks.handledError = null
    mocks.usesAI.mockReturnValue(false)
    mocks.save.mockImplementation(async ({ metadata, files }: ProjectSerialized) => ({
      metadata: {
        owner: 'alice',
        name: 'project',
        revision: (metadata.revision ?? 6) + 1,
        visibility: Visibility.Private
      },
      files
    }))
    mocks.updateProject.mockImplementation(
      async (_owner: string, _name: string, params: { expectedRevision: number }) => ({
        owner: 'alice',
        name: 'project',
        revision: params.expectedRevision + 1,
        visibility: Visibility.Public,
        description: 'Old description',
        instructions: 'Old instructions'
      })
    )
    mocks.createProjectRelease.mockImplementation(
      async (_owner: string, _name: string, params: { expectedProjectRevision: number }) => ({
        name: 'v1.0.0',
        projectRevision: params.expectedProjectRevision + 1
      })
    )
  })

  it.each([true, false])(
    'publishes metadata and release without overwriting saved generation drafts (in editor: %s)',
    async (inEditor) => {
      const project = makeProject()
      const draftFile = fromText('index.json', '{"phase":"draft"}')
      const { wrapper } = mountModal(project, inEditor, { 'assets/sprite-gens/Hero/index.json': draftFile })

      await wrapper.get('textarea').setValue('Release notes')
      await wrapper.get('form').trigger('submit')
      await flushPromises()

      expect(project.export).not.toHaveBeenCalled()
      expect(mocks.save).not.toHaveBeenCalled()
      expect(mocks.updateProject).toHaveBeenCalledExactlyOnceWith('alice', 'project', {
        visibility: Visibility.Public,
        description: 'Old description',
        instructions: 'Old instructions',
        expectedRevision: 6
      })
      expect(mocks.updateProject).toHaveBeenCalledBefore(mocks.createProjectRelease)
      expect(mocks.createProjectRelease).toHaveBeenCalledWith('alice', 'project', {
        name: expect.stringMatching(/^v0\.0\.0\+/),
        description: 'Release notes',
        expectedProjectRevision: 7
      })
      expect(project.revision).toBe(8)
      expect(wrapper.emitted('resolved')).toHaveLength(1)
    }
  )

  it('flushes pending editor edits alongside generation drafts before publishing', async () => {
    const project = makeProject()
    const draftFile = fromText('index.json', '{"phase":"draft"}')
    const editedMain = fromText('main.spx', 'onStart => { println("edited") }')
    const { wrapper, editing, editorProject } = mountModal(project, true, {
      'assets/sprite-gens/Hero/index.json': draftFile
    })
    editing!.startEditing()
    editorProject!.markDirty({ 'main.spx': editedMain })
    await flushPromises()
    expect(editing!.dirty).toBe(true)

    await wrapper.get('textarea').setValue('Release notes')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(mocks.save).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        files: expect.objectContaining({
          'assets/sprite-gens/Hero/index.json': draftFile
        })
      }),
      expect.any(AbortSignal)
    )
    expect(mocks.save).toHaveBeenCalledBefore(mocks.updateProject)
    expect(mocks.updateProject).toHaveBeenCalledExactlyOnceWith('alice', 'project', {
      visibility: Visibility.Public,
      description: 'Old description',
      instructions: 'Old instructions',
      expectedRevision: 7
    })
    expect(mocks.createProjectRelease).toHaveBeenCalledWith('alice', 'project', {
      name: expect.stringMatching(/^v0\.0\.0\+/),
      description: 'Release notes',
      expectedProjectRevision: 8
    })
    expect(editing!.dirty).toBe(false)
    expect(project.revision).toBe(9)
    expect(wrapper.emitted('resolved')).toHaveLength(1)
    editing!.dispose()
  })

  it('aborts publication when flushing pending editor edits fails', async () => {
    const project = makeProject()
    const draftFile = fromText('index.json', '{"phase":"draft"}')
    const error = new Error('autosave failed')
    mocks.save.mockRejectedValue(error)
    const { wrapper, editing, editorProject } = mountModal(project, true, {
      'assets/sprite-gens/Hero/index.json': draftFile
    })
    editing!.startEditing()
    editorProject!.markDirty({ 'main.spx': fromText('main.spx', 'dirty') })
    await flushPromises()

    await wrapper.get('textarea').setValue('Release notes')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(mocks.handledError).toBe(error)
    expect(mocks.updateProject).not.toHaveBeenCalled()
    expect(mocks.createProjectRelease).not.toHaveBeenCalled()
    expect(wrapper.emitted('resolved')).toBeUndefined()
    editing!.dispose()
  })

  it.each([true, false])(
    'saves updated AI description while preserving generation drafts (in editor: %s)',
    async (inEditor) => {
      mocks.usesAI.mockReturnValue(true)
      const project = makeProject()
      const gameFile = fromText('main.spx', 'onStart => {}')
      const draftFile = fromText('index.json', '{"phase":"draft"}')
      const serialized = {
        metadata: { revision: 6, visibility: Visibility.Private, aiDescription: 'Updated AI description' },
        files: { 'main.spx': gameFile }
      }
      const { wrapper, writeToCloud } = mountModal(project, inEditor, {
        'assets/sprite-gens/Hero/index.json': draftFile
      })
      const [releaseDescription, projectDescription] = wrapper.findAll('textarea')
      vi.mocked(project.export).mockImplementation(async () => {
        await projectDescription.setValue('Unsubmitted description')
        return serialized
      })

      await releaseDescription.setValue('Release notes')
      await wrapper.get('form').trigger('submit')
      await flushPromises()

      expect(project.ensureAIDescription).toHaveBeenCalledExactlyOnceWith(true, expect.any(AbortSignal))
      expect(project.ensureAIDescription).toHaveBeenCalledBefore(mocks.save)
      if (writeToCloud != null) {
        expect(writeToCloud).toHaveBeenCalledTimes(1)
        expect(project.ensureAIDescription).toHaveBeenCalledBefore(writeToCloud)
        expect(writeToCloud).toHaveBeenCalledBefore(mocks.save)
      }
      expect(mocks.save).toHaveBeenCalledExactlyOnceWith({
        metadata: serialized.metadata,
        files: inEditor ? { ...serialized.files, 'assets/sprite-gens/Hero/index.json': draftFile } : serialized.files
      })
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
    }
  )

  it('keeps the current revision and private visibility when the metadata patch fails', async () => {
    const project = makeProject()
    const { wrapper } = mountModal(project)
    const error = new Error('metadata update failed')
    mocks.updateProject.mockRejectedValue(error)

    await wrapper.get('textarea').setValue('Release notes')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(mocks.handledError).toBe(error)
    expect(mocks.save).not.toHaveBeenCalled()
    expect(project.revision).toBe(6)
    expect(project.visibility).toBe(Visibility.Private)
    expect(mocks.createProjectRelease).not.toHaveBeenCalled()
    expect(wrapper.emitted('resolved')).toBeUndefined()
  })

  it('keeps the project public without overwriting generation drafts when release creation fails', async () => {
    const project = makeProject()
    const draftFile = fromText('index.json', '{"phase":"draft"}')
    const { wrapper } = mountModal(project, true, { 'assets/sprite-gens/Hero/index.json': draftFile })
    const error = new Error('release failed')
    mocks.createProjectRelease.mockRejectedValue(error)

    await wrapper.get('textarea').setValue('Release notes')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(mocks.handledError).toBe(error)
    expect(mocks.save).not.toHaveBeenCalled()
    expect(project.visibility).toBe(Visibility.Public)
    expect(project.revision).toBe(7)
    expect(wrapper.emitted('resolved')).toBeUndefined()
  })
})
