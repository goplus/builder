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
    export: vi.fn().mockImplementation(async () => ({
      metadata: {
        owner: 'alice',
        name: 'project',
        revision: project.revision,
        visibility: project.visibility,
        description: project.description,
        instructions: project.instructions,
        thumbnail: project.thumbnail
      },
      files: { 'main.spx': gameFile }
    })),
    setMetadata: vi.fn((metadata: PartialMetadata) => {
      Object.assign(project, metadata)
    })
  }
  return project as unknown as SpxProject
}

function makeEditorProject(project: SpxProject, genFiles: Files) {
  const extraFilesRef = shallowRef<Files>(genFiles)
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
      return { ...project.exportFiles(), ...extraFilesRef.value }
    },
    async load() {},
    async export(signal?: AbortSignal): Promise<ProjectSerialized> {
      const { metadata, files } = await project.export(signal)
      return { metadata, files: { ...files, ...extraFilesRef.value } }
    }
  }
  return {
    composed,
    markDirty(nextFiles: Files) {
      extraFilesRef.value = { ...extraFilesRef.value, ...nextFiles }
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
        visibility: metadata.visibility ?? Visibility.Private,
        ...(metadata.description != null && { description: metadata.description }),
        ...(metadata.instructions != null && { instructions: metadata.instructions }),
        ...(metadata.thumbnail !== undefined && { thumbnail: metadata.thumbnail })
      },
      files
    }))
    mocks.createProjectRelease.mockImplementation(
      async (_owner: string, _name: string, params: { expectedProjectRevision: number }) => ({
        name: 'v1.0.0',
        projectRevision: params.expectedProjectRevision + 1
      })
    )
  })

  it('publishes all editor files including generation drafts and creates a release', async () => {
    const project = makeProject()
    const draftFile = fromText('index.json', '{"phase":"draft"}')
    const { wrapper, writeToCloud } = mountModal(project, true, {
      'assets/sprite-gens/Hero/index.json': draftFile
    })

    await wrapper.get('textarea').setValue('Release notes')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(writeToCloud).toHaveBeenCalledTimes(1)
    expect(mocks.save).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        metadata: expect.objectContaining({
          revision: 6,
          visibility: Visibility.Public,
          description: 'Old description',
          instructions: 'Old instructions'
        }),
        files: expect.objectContaining({
          'main.spx': expect.anything(),
          'assets/sprite-gens/Hero/index.json': draftFile
        })
      })
    )
    expect(mocks.save).toHaveBeenCalledBefore(mocks.createProjectRelease)
    expect(mocks.createProjectRelease).toHaveBeenCalledWith('alice', 'project', {
      name: expect.stringMatching(/^v0\.0\.0\+/),
      description: 'Release notes',
      expectedProjectRevision: 7
    })
    expect(project.visibility).toBe(Visibility.Public)
    expect(project.revision).toBe(8)
    expect(wrapper.emitted('resolved')).toHaveLength(1)
  })

  it('publishes game files directly when opened outside the editor', async () => {
    const project = makeProject()
    const { wrapper } = mountModal(project, false)

    await wrapper.get('textarea').setValue('Release notes')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(mocks.save).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        metadata: expect.objectContaining({
          revision: 6,
          visibility: Visibility.Public
        }),
        files: expect.objectContaining({
          'main.spx': expect.anything()
        })
      })
    )
    expect(mocks.createProjectRelease).toHaveBeenCalledWith('alice', 'project', {
      name: expect.stringMatching(/^v0\.0\.0\+/),
      description: 'Release notes',
      expectedProjectRevision: 7
    })
    expect(project.revision).toBe(8)
    expect(wrapper.emitted('resolved')).toHaveLength(1)
  })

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

    expect(mocks.save).toHaveBeenCalledTimes(2)
    expect(mocks.save).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        files: expect.objectContaining({
          'main.spx': editedMain,
          'assets/sprite-gens/Hero/index.json': draftFile
        })
      }),
      expect.any(AbortSignal)
    )
    expect(mocks.save).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        metadata: expect.objectContaining({
          revision: 7,
          visibility: Visibility.Public
        }),
        files: expect.objectContaining({
          'main.spx': editedMain,
          'assets/sprite-gens/Hero/index.json': draftFile
        })
      })
    )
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
    expect(mocks.createProjectRelease).not.toHaveBeenCalled()
    expect(wrapper.emitted('resolved')).toBeUndefined()
    editing!.dispose()
  })

  it.each([true, false])(
    'refreshes AI description with submitted metadata before saving (in editor: %s)',
    async (inEditor) => {
      mocks.usesAI.mockReturnValue(true)
      const project = makeProject()
      const gameFile = fromText('main.spx', 'onStart => {}')
      const draftFile = fromText('index.json', '{"phase":"draft"}')
      const serialized = {
        metadata: {
          revision: 6,
          visibility: Visibility.Private,
          aiDescription: 'Updated AI description',
          aiDescriptionHash: 'hash-123'
        },
        files: { 'main.spx': gameFile }
      }
      const { wrapper, writeToCloud } = mountModal(project, inEditor, {
        'assets/sprite-gens/Hero/index.json': draftFile
      })
      const [releaseDescription, projectDescription, projectInstructions] = wrapper.findAll('textarea')
      await releaseDescription.setValue('Release notes')
      await projectDescription.setValue('New description')
      await projectInstructions.setValue('New instructions')
      vi.mocked(project.export).mockImplementationOnce(async () => {
        await projectDescription.setValue('Unsubmitted description')
        return serialized
      })

      await wrapper.get('form').trigger('submit')
      await flushPromises()

      expect(project.ensureAIDescription).toHaveBeenCalledExactlyOnceWith(true, expect.any(AbortSignal), {
        description: 'New description',
        instructions: 'New instructions'
      })
      if (writeToCloud != null) {
        expect(writeToCloud).toHaveBeenCalledTimes(1)
        expect(project.ensureAIDescription).toHaveBeenCalledBefore(writeToCloud)
      }
      expect(mocks.save).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          metadata: expect.objectContaining({
            revision: 6,
            visibility: Visibility.Public,
            description: 'New description',
            instructions: 'New instructions',
            aiDescription: 'Updated AI description',
            aiDescriptionHash: 'hash-123'
          }),
          files: inEditor
            ? { 'main.spx': gameFile, 'assets/sprite-gens/Hero/index.json': draftFile }
            : { 'main.spx': gameFile }
        })
      )
      expect(mocks.createProjectRelease).toHaveBeenCalledWith('alice', 'project', {
        name: expect.stringMatching(/^v0\.0\.0\+/),
        description: 'Release notes',
        expectedProjectRevision: 7
      })
      expect(project.visibility).toBe(Visibility.Public)
      expect(project.description).toBe('New description')
      expect(project.instructions).toBe('New instructions')
      expect(project.revision).toBe(8)
      expect(wrapper.emitted('resolved')).toHaveLength(1)
    }
  )

  it('keeps the current revision and private visibility when saving fails', async () => {
    const project = makeProject()
    const { wrapper } = mountModal(project)
    const error = new Error('save failed')
    mocks.save.mockRejectedValue(error)

    await wrapper.get('textarea').setValue('Release notes')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(mocks.handledError).toBe(error)
    expect(project.revision).toBe(6)
    expect(project.visibility).toBe(Visibility.Private)
    expect(mocks.createProjectRelease).not.toHaveBeenCalled()
    expect(wrapper.emitted('resolved')).toBeUndefined()
  })

  it('keeps the saved revision and public visibility when release creation fails', async () => {
    const project = makeProject()
    const draftFile = fromText('index.json', '{"phase":"draft"}')
    const { wrapper } = mountModal(project, true, { 'assets/sprite-gens/Hero/index.json': draftFile })
    const error = new Error('release failed')
    mocks.createProjectRelease.mockRejectedValue(error)

    await wrapper.get('textarea').setValue('Release notes')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(mocks.handledError).toBe(error)
    expect(project.visibility).toBe(Visibility.Public)
    expect(project.revision).toBe(7)
    expect(wrapper.emitted('resolved')).toBeUndefined()
  })
})
