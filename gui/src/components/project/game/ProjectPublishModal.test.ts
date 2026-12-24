import { createEditorFlush } from '@/components/editor/common/flush'
import { defineComponent } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import * as aigc from '@/apis/aigc'
import { Visibility } from '@/apis/common'
import { cloudHelpers, createFileWithUniversalUrl } from '@/models/common/cloud'
import { hashFiles } from '@/models/common/hash'
import { GameProject } from '@/models/game/project'
import { CloudEditing } from '@/components/editor/common/editing'
import { History } from '@/components/editor/common/history'
import ProjectPublishModal from './ProjectPublishModal.vue'

const mocks = vi.hoisted(() => ({
  createProjectRelease: vi.fn(),
  updateProject: vi.fn(),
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

vi.mock('@/apis/project', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/apis/project')>()),
  updateProject: mocks.updateProject
}))

vi.mock('@/apis/project-release', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/apis/project-release')>()),
  createProjectRelease: mocks.createProjectRelease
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
    UIFormDialog: Stub,
    UIImg: Stub,
    UITextInput: TextInputStub,
    useForm: (fields: Record<string, [unknown]>) => ({
      value: Object.fromEntries(Object.entries(fields).map(([key, [value]]) => [key, value]))
    })
  }
})

import { mockRecord } from '@/models/common/cloud-test'
function makeProject() {
  const project = new GameProject()
  project.setMetadata({
    displayName: 'Project',
    description: 'Old description',
    instructions: 'Old instructions',
    thumbnail: null
  })
  onTestFinished(() => project.dispose())
  return project
}

function startEditing(project: GameProject) {
  const editing = new CloudEditing(
    project,
    cloudHelpers,
    { load: vi.fn(), save: vi.fn(), clear: vi.fn() },
    () => true,
    { username: 'alice' },
    { confirmOpenTargetWithAnotherInCache: vi.fn(), confirmDiscardStaleCache: vi.fn(), openProject: vi.fn() },
    { record: mockRecord({ owner: 'alice', revision: 6, releaseCount: 2 }), project: project.snapshot() }
  )
  editing.disposeOnSignal(project.getSignal())
  editing.startEditing()
  return editing
}

function mountModal(
  project: GameProject,
  editing = startEditing(project),
  history = new History(project, editing.mutex)
) {
  const wrapper = mount(ProjectPublishModal, {
    props: {
      editor: { project, editing, history, ...createEditorFlush(editing, () => project.flushThumbnail()) },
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
  return { wrapper, editing, history }
}

describe('ProjectPublishModal', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mocks.handledError = null
    mocks.updateProject.mockImplementation(async (owner, name, { expectedRevision, ...updates }) => ({
      owner,
      name,
      ...updates,
      revision: expectedRevision + 1
    }))
    mocks.createProjectRelease.mockImplementation(async (_owner, _name, params) => ({
      name: params.name,
      projectRevision: params.expectedProjectRevision + 1
    }))
  })

  it('reopens after a failed save and releases the revision with the prepared cover and AI description', async () => {
    const project = makeProject()
    project.stage.setCode('var player ai.Player')
    const coverUrl = 'https://example.org/cover.png'
    const cover = createFileWithUniversalUrl(coverUrl)
    const takeScreenshot = vi.fn(async () => cover)
    project.bindScreenshotTaker(takeScreenshot)
    const generate = vi.spyOn(aigc, 'generateProjectDescription').mockResolvedValue('Prepared description')
    const hash = await hashFiles(project.exportGameFiles())
    const { wrapper, editing, history } = mountModal(project)
    const failed = new Error('failed to save')
    mocks.updateProject.mockRejectedValueOnce(failed)
    await wrapper.get('textarea').setValue('First try')
    await wrapper.get('form').trigger('submit')
    await vi.waitFor(() => expect(mocks.handledError).toBe(failed))
    expect(mocks.createProjectRelease).not.toHaveBeenCalled()
    expect(editing.dirty).toBe(true)
    expect(editing.record?.revision).toBe(6)
    const prepared = project.snapshot()
    expect(prepared.metadata).toMatchObject({
      thumbnail: cover,
      aiDescription: 'Prepared description',
      aiDescriptionHash: hash
    })
    wrapper.unmount()

    const { wrapper: retry } = mountModal(project, editing, history)
    await retry.get('textarea').setValue('Retry')
    await retry.get('form').trigger('submit')
    await vi.waitFor(() => expect(retry.emitted('resolved')).toHaveLength(1))
    expect(generate).toHaveBeenCalledOnce()
    expect(takeScreenshot).toHaveBeenCalledOnce()
    expect(mocks.updateProject).toHaveBeenCalledTimes(3)
    for (const [, , draft] of mocks.updateProject.mock.calls.slice(0, 2)) {
      expect(draft).toMatchObject({
        expectedRevision: 6,
        visibility: Visibility.Private,
        thumbnail: coverUrl,
        files: {
          'builder-ai-description.md': expect.stringContaining(encodeURIComponent('Prepared description')),
          'builder-ai-description.hash': expect.stringContaining(encodeURIComponent(hash))
        }
      })
    }
    expect(mocks.updateProject).toHaveBeenLastCalledWith('alice', 'project', {
      expectedRevision: 7,
      visibility: Visibility.Public
    })
    expect(mocks.createProjectRelease).toHaveBeenCalledWith(
      'alice',
      'project',
      expect.objectContaining({ description: 'Retry', expectedProjectRevision: 8 }),
      expect.any(AbortSignal)
    )
    expect(editing.dirty).toBe(false)
    expect(project.snapshot()).toBe(prepared)
    expect(editing.record?.revision).toBe(9)
    expect(history.getUndoAction()).toBeNull()
  })

  it('keeps submitted details as one undoable draft edit across a failed publication and retry', async () => {
    const project = makeProject()
    const { wrapper, editing, history } = mountModal(project)
    const [release, description, instructions] = wrapper.findAll('textarea')
    await release.setValue('New version')
    await description.setValue('New description')
    await instructions.setValue('New instructions')
    const failed = new Error('offline')
    mocks.updateProject.mockRejectedValueOnce(failed)
    await wrapper.get('form').trigger('submit')
    await vi.waitFor(() => expect(mocks.handledError).toBe(failed))
    expect(project.description).toBe('New description')
    expect(project.instructions).toBe('New instructions')
    expect(mocks.updateProject).toHaveBeenCalledOnce()
    expect(mocks.createProjectRelease).not.toHaveBeenCalled()
    wrapper.unmount()

    const { wrapper: retry } = mountModal(project, editing, history)
    await retry.get('textarea').setValue('New version')
    await retry.get('form').trigger('submit')
    await vi.waitFor(() => expect(retry.emitted('resolved')).toHaveLength(1))
    expect(mocks.updateProject).toHaveBeenCalledTimes(3)
    expect(mocks.updateProject.mock.calls[1][2]).toMatchObject({
      description: 'New description',
      instructions: 'New instructions',
      expectedRevision: 6
    })
    expect(mocks.updateProject).toHaveBeenLastCalledWith('alice', 'project', {
      visibility: Visibility.Public,
      expectedRevision: 7
    })
    expect(mocks.createProjectRelease).toHaveBeenCalledWith(
      'alice',
      'project',
      {
        name: expect.stringMatching(/^v0\.0\.0\+/),
        description: 'New version',
        expectedProjectRevision: 8
      },
      expect.any(AbortSignal)
    )
    expect(editing.dirty).toBe(false)
    await history.undo()
    expect(history.getUndoAction()).toBeNull()
    expect(project.metadata).toMatchObject({
      description: 'Old description',
      instructions: 'Old instructions'
    })
    expect(editing.record).toMatchObject({ visibility: Visibility.Public, revision: 9 })
    expect(editing.dirty).toBe(true)
    await history.redo()
    expect(project.description).toBe('New description')
    expect(project.instructions).toBe('New instructions')
    expect(mocks.createProjectRelease).toHaveBeenCalledOnce()
  })

  it('publishes an unchanged public game without generating another save or undo step', async () => {
    const project = makeProject()
    const { wrapper, editing, history } = mountModal(project)
    editing.requireRecord().visibility = Visibility.Public
    await wrapper.get('textarea').setValue('Release notes')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(mocks.updateProject).not.toHaveBeenCalled()
    expect(mocks.createProjectRelease).toHaveBeenCalledWith(
      'alice',
      'project',
      expect.objectContaining({ expectedProjectRevision: 6, description: 'Release notes' }),
      expect.any(AbortSignal)
    )
    expect(history.getUndoAction()).toBeNull()
    expect(editing.dirty).toBe(false)
  })

  it('keeps the saved file revision when the metadata patch fails', async () => {
    const project = makeProject()
    const { wrapper, editing } = mountModal(project)
    project.stage.setCode('println "edited"')
    const error = new Error('metadata update failed')
    mocks.updateProject
      .mockResolvedValueOnce({ revision: 7, visibility: Visibility.Private })
      .mockRejectedValueOnce(error)

    await wrapper.get('textarea').setValue('Release notes')
    await wrapper.get('form').trigger('submit')
    await vi.waitFor(() => expect(mocks.handledError).toBe(error))
    expect(editing.record?.revision).toBe(7)
    expect(editing.record?.visibility).toBe(Visibility.Private)
    expect(mocks.createProjectRelease).not.toHaveBeenCalled()
    expect(wrapper.emitted('resolved')).toBeUndefined()
  })

  it('keeps the project public and the modal open when release creation fails', async () => {
    const project = makeProject()
    const { wrapper, editing } = mountModal(project)
    const error = new Error('release failed')
    mocks.createProjectRelease.mockRejectedValue(error)

    await wrapper.get('textarea').setValue('Release notes')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(mocks.handledError).toBe(error)
    expect(editing.record?.visibility).toBe(Visibility.Public)
    expect(editing.record?.revision).toBe(7)
    expect(wrapper.emitted('resolved')).toBeUndefined()
  })
})
