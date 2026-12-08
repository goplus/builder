import { defineComponent, shallowRef } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Visibility } from '@/apis/common'
import { fromText, type Files } from '@/models/common/file'
import type { GameProject } from '@/models/game/project'
import { Editing } from '@/components/editor/common/editing'
import ProjectPublishModal from './ProjectPublishModal.vue'

const mocks = vi.hoisted(() => ({
  createProjectRelease: vi.fn(),
  updateProject: vi.fn(),
  save: vi.fn(),
  saveFile: vi.fn(),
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
  cloudHelpers: { save: mocks.save },
  saveFile: mocks.saveFile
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
  const filesRef = shallowRef<Files>({})
  const project = {
    owner: 'alice',
    name: 'project',
    displayName: 'Project',
    description: 'Old description',
    instructions: 'Old instructions',
    thumbnail: null as ReturnType<typeof fromText> | null,
    visibility: Visibility.Private,
    revision: 6,
    releaseCount: 2,
    aiDescription: null as string | null,
    aiDescriptionHash: null as string | null,
    getSignal: () => new AbortController().signal,
    flushThumbnail: vi.fn().mockResolvedValue(undefined),
    ensureAIDescription: vi.fn().mockResolvedValue(null),
    exportFiles: () => filesRef.value,
    dirtyFiles: (files: Files = { 'main.spx': fromText('main.spx', 'println("hi")') }) => {
      filesRef.value = files
    },
    export: vi.fn(async () => ({
      metadata: {
        owner: project.owner,
        name: project.name,
        revision: project.revision,
        visibility: project.visibility,
        aiDescription: project.aiDescription,
        aiDescriptionHash: project.aiDescriptionHash
      },
      files: filesRef.value
    })),
    setMetadata: vi.fn((metadata: Record<string, unknown>) => {
      Object.assign(project, metadata)
    })
  }
  return project as unknown as GameProject & { dirtyFiles: (files?: Files) => void }
}

function mountModal(project: GameProject, inEditor = true) {
  const editing = inEditor
    ? new Editing(
        project,
        { load: vi.fn(), save: mocks.save },
        {
          load: vi.fn().mockResolvedValue(null),
          save: vi.fn().mockResolvedValue(undefined),
          clear: vi.fn().mockResolvedValue(undefined)
        },
        () => true,
        { username: 'alice' }
      )
    : undefined
  editing?.startEditing()
  const flushSaving = editing == null ? null : vi.spyOn(editing, 'flushSaving')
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
  return { wrapper, editing, flushSaving, writeToCloud }
}

describe('ProjectPublishModal', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mocks.handledError = null
    mocks.usesAI.mockReturnValue(false)
    mocks.saveFile.mockResolvedValue('kodo://test/thumbnail.jpg')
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
      releaseCount: 2,
      visibility: Visibility.Public,
      description: 'Old description',
      instructions: 'Old instructions',
      thumbnail: ''
    })
    mocks.createProjectRelease.mockResolvedValue({ name: 'v1.0.0', projectRevision: 9 })
  })

  it.each([true, false])('publishes without saving files when already clean (in editor: %s)', async (inEditor) => {
    const project = makeProject()
    const { wrapper, flushSaving, writeToCloud } = mountModal(project, inEditor)
    const [releaseDescription, projectDescription] = wrapper.findAll('textarea')
    mocks.updateProject.mockImplementation(async () => {
      await projectDescription.setValue('Unsubmitted description')
      return {
        owner: 'alice',
        name: 'project',
        revision: 7,
        releaseCount: 2,
        visibility: Visibility.Public,
        description: 'Old description',
        instructions: 'Old instructions',
        thumbnail: ''
      }
    })
    mocks.createProjectRelease.mockResolvedValue({ name: 'v1.0.0', projectRevision: 8 })

    await releaseDescription.setValue('Release notes')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    if (flushSaving != null && writeToCloud != null) {
      expect(flushSaving).toHaveBeenCalledTimes(1)
      expect(writeToCloud).toHaveBeenCalledTimes(1)
      expect(flushSaving).toHaveBeenCalledBefore(writeToCloud)
    }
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
    expect(project.releaseCount).toBe(3)
    expect(wrapper.emitted('resolved')).toHaveLength(1)
  })

  it('flushes pending editor edits once before updating metadata and creating the release', async () => {
    const project = makeProject()
    const { wrapper, editing } = mountModal(project, true)
    const draftFiles = { 'assets/sprite-gens/Hero/index.json': fromText('index.json', '{}') }
    project.dirtyFiles(draftFiles)
    await flushPromises()
    expect(editing!.dirty).toBe(true)

    await wrapper.get('textarea').setValue('Release notes')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(editing!.dirty).toBe(false)
    expect(mocks.save).toHaveBeenCalledTimes(1)
    expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({ files: draftFiles }), expect.any(AbortSignal))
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
    expect(project.revision).toBe(9)
    expect(wrapper.emitted('resolved')).toHaveLength(1)
  })

  it('flushes and uploads a captured thumbnail even when editor files are clean', async () => {
    const project = makeProject()
    const localThumbnail = fromText('thumbnail.jpg', 'img-bytes')
    vi.mocked(project.flushThumbnail).mockImplementation(async () => {
      project.thumbnail = localThumbnail
    })
    mocks.updateProject.mockResolvedValue({
      owner: 'alice',
      name: 'project',
      revision: 7,
      releaseCount: 2,
      visibility: Visibility.Public,
      description: 'Old description',
      instructions: 'Old instructions',
      thumbnail: 'kodo://test/thumbnail.jpg'
    })
    mocks.createProjectRelease.mockResolvedValue({ name: 'v1.0.0', projectRevision: 8 })

    const { wrapper } = mountModal(project, true)
    await wrapper.get('textarea').setValue('Release notes')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(project.flushThumbnail).toHaveBeenCalledTimes(1)
    expect(mocks.saveFile).toHaveBeenCalledExactlyOnceWith(localThumbnail, { signal: expect.any(AbortSignal) })
    expect(mocks.save).not.toHaveBeenCalled()
    expect(mocks.updateProject).toHaveBeenCalledExactlyOnceWith('alice', 'project', {
      visibility: Visibility.Public,
      description: 'Old description',
      instructions: 'Old instructions',
      thumbnail: 'kodo://test/thumbnail.jpg',
      expectedRevision: 6
    })
    expect(project.thumbnail?.meta.universalUrl).toBe('kodo://test/thumbnail.jpg')
    expect(wrapper.emitted('resolved')).toHaveLength(1)
  })

  it.each([true, false])('saves regenerated AI description before publishing (in editor: %s)', async (inEditor) => {
    mocks.usesAI.mockReturnValue(true)
    const project = makeProject()
    project.aiDescription = 'Old AI description'
    project.aiDescriptionHash = 'old-hash'
    vi.mocked(project.ensureAIDescription).mockImplementation(async () => {
      project.aiDescription = 'Updated AI description'
      project.aiDescriptionHash = 'new-hash'
      return project.aiDescription
    })

    const { wrapper } = mountModal(project, inEditor)
    await wrapper.get('textarea').setValue('Release notes')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(project.ensureAIDescription).toHaveBeenCalledExactlyOnceWith(true, expect.any(AbortSignal))
    expect(project.ensureAIDescription).toHaveBeenCalledBefore(mocks.save)
    expect(mocks.save).toHaveBeenCalledTimes(1)
    expect(mocks.save.mock.calls[0]?.[0]).toMatchObject({
      metadata: { aiDescription: 'Updated AI description', aiDescriptionHash: 'new-hash' }
    })
    expect(mocks.save).toHaveBeenCalledBefore(mocks.updateProject)
    expect(mocks.updateProject).toHaveBeenCalledExactlyOnceWith('alice', 'project', {
      visibility: Visibility.Public,
      description: 'Old description',
      instructions: 'Old instructions',
      expectedRevision: 7
    })
    expect(project.revision).toBe(9)
    expect(wrapper.emitted('resolved')).toHaveLength(1)
  })

  it.each([true, false])(
    'skips saving files when AI description is already up to date (in editor: %s)',
    async (inEditor) => {
      mocks.usesAI.mockReturnValue(true)
      const project = makeProject()
      project.aiDescription = 'Existing AI description'
      project.aiDescriptionHash = 'same-hash'
      mocks.updateProject.mockResolvedValue({
        owner: 'alice',
        name: 'project',
        revision: 7,
        releaseCount: 2,
        visibility: Visibility.Public,
        description: 'Old description',
        instructions: 'Old instructions',
        thumbnail: ''
      })
      mocks.createProjectRelease.mockResolvedValue({ name: 'v1.0.0', projectRevision: 8 })

      const { wrapper } = mountModal(project, inEditor)
      await wrapper.get('textarea').setValue('Release notes')
      await wrapper.get('form').trigger('submit')
      await flushPromises()

      expect(project.ensureAIDescription).toHaveBeenCalledExactlyOnceWith(true, expect.any(AbortSignal))
      expect(mocks.save).not.toHaveBeenCalled()
      expect(mocks.updateProject).toHaveBeenCalledExactlyOnceWith('alice', 'project', {
        visibility: Visibility.Public,
        description: 'Old description',
        instructions: 'Old instructions',
        expectedRevision: 6
      })
      expect(project.revision).toBe(8)
      expect(wrapper.emitted('resolved')).toHaveLength(1)
    }
  )

  it('keeps the saved file revision when the metadata patch fails', async () => {
    const project = makeProject()
    const { wrapper } = mountModal(project)
    project.dirtyFiles()
    await flushPromises()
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
    mocks.updateProject.mockResolvedValue({
      owner: 'alice',
      name: 'project',
      revision: 7,
      releaseCount: 2,
      visibility: Visibility.Public,
      description: 'Old description',
      instructions: 'Old instructions',
      thumbnail: ''
    })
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
