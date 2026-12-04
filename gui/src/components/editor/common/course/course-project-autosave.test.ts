import { mount } from '@vue/test-utils'
import { defineComponent, h, nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DefaultException } from '@/utils/exception'
import { createI18n } from '@/utils/i18n'
import { ApiException, ApiExceptionCode } from '@/apis/common/exception'
import { updateProject, Visibility, type ProjectData } from '@/apis/project'
import { cloudHelpers } from '@/models/common/cloud'
import { GuidedCourseProject } from '@/models/guided-course/project'
import EditorAutoSaveStateIcon from '@/components/editor/common/navbar/EditorAutoSaveStateIcon.vue'
import { Editing } from '@/components/editor/common/editing'

vi.mock('@/models/common/hash', async (original) => ({
  ...(await original<typeof import('@/models/common/hash')>()),
  hashFileCollection: async () => 'hash'
}))
vi.mock('@/apis/project', async (original) => ({
  ...(await original<typeof import('@/apis/project')>()),
  updateProject: vi.fn()
}))
function setup({ loading = false } = {}) {
  const project = new GuidedCourseProject()
  project.setMetadata({
    owner: 'alice',
    name: 'lesson',
    id: 'lesson-id',
    displayName: 'Lesson',
    revision: 1,
    visibility: Visibility.Private
  })
  const wrapper = mount(
    defineComponent({
      setup() {
        const editing = new Editing(
          project,
          cloudHelpers,
          { load: async () => null, save: async () => {}, clear: async () => {} },
          () => navigator.onLine,
          { username: 'alice' },
          { confirmOpenTargetWithAnotherInCache: vi.fn(), confirmDiscardStaleCache: vi.fn(), openProject: vi.fn() }
        )
        editing.disposeOnSignal(project.getSignal())
        editing.startEditing()
        return () => h(EditorAutoSaveStateIcon, { editing: loading ? null : editing })
      }
    }),
    {
      global: {
        plugins: [createI18n({ lang: 'en' })],
        stubs: { UITooltip: { template: '<div><slot name="trigger" /><slot /></div>' } }
      }
    }
  )
  return {
    project,
    label: () => wrapper.text(),
    dispose: () => {
      wrapper.unmount()
      project.dispose()
    }
  }
}

describe('the course auto-save indicator', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.resetAllMocks()
    vi.restoreAllMocks()
    vi.useRealTimers()
  })
  const saved = {
    owner: 'alice',
    name: 'lesson',
    revision: 2,
    visibility: Visibility.Private,
    releaseCount: 0
  } as ProjectData

  it('shows the saved icon while the editing session is loading', () => {
    const { label, dispose } = setup({ loading: true })
    try {
      expect(label()).toBe('Saved')
    } finally {
      dispose()
    }
  })

  it('shows the newest edit as pending while the previous snapshot is being written', async () => {
    let finishFirst!: (value: ProjectData) => void
    vi.mocked(updateProject)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishFirst = resolve
          })
      )
      .mockResolvedValueOnce({ ...saved, revision: 3 })
    const { project, label, dispose } = setup()
    try {
      expect(label()).toBe('Saved')
      project.setPrompt('First draft')
      await nextTick()
      expect(label()).toBe('Pending save')
      await vi.advanceTimersByTimeAsync(1500)
      expect(label()).toBe('Saving')
      project.setPrompt('Second draft')
      await nextTick()
      expect(label()).toBe('Pending save')
      finishFirst(saved)
      await vi.advanceTimersByTimeAsync(0)
      expect(label()).toBe('Pending save')
      await vi.advanceTimersByTimeAsync(1500)
      expect(label()).toBe('Saved')
      expect(updateProject).toHaveBeenCalledTimes(2)
    } finally {
      dispose()
    }
  })

  it('pauses writes after a cloud revision conflict and preserves subsequent local edits', async () => {
    vi.mocked(updateProject).mockRejectedValueOnce(
      new ApiException(ApiExceptionCode.errorProjectStateMismatch, 'stale revision', {
        req: new Request('https://example.test/projects/alice/lesson')
      })
    )
    const { project, label, dispose } = setup()
    try {
      project.setPrompt('Unpublished draft')
      await nextTick()
      await vi.advanceTimersByTimeAsync(1500)
      expect(label()).toContain('Failed to save')
      project.setPrompt('Keep editing locally')
      await nextTick()
      await vi.advanceTimersByTimeAsync(10000)
      expect(label()).toContain('Failed to save')
      expect(updateProject).toHaveBeenCalledOnce()
      expect(project.prompt).toBe('Keep editing locally')
      expect(project.metadata.revision).toBe(1)
    } finally {
      dispose()
    }
  })

  it('shows the failure and retry, reports offline while disconnected and updates after a successful retry', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
    vi.mocked(updateProject)
      .mockRejectedValueOnce(new DefaultException({ en: 'Storage is unavailable', zh: '暂时无法访问存储' }))
      .mockResolvedValueOnce(saved)
    const { project, label, dispose } = setup()
    try {
      project.setPrompt('Retry this edit')
      await nextTick()
      await vi.advanceTimersByTimeAsync(1500)
      expect(label()).toBe('Failed to save: Storage is unavailable')
      online.mockReturnValue(false)
      window.dispatchEvent(new Event('offline'))
      await nextTick()
      expect(label()).toBe('No internet connection')
      online.mockReturnValue(true)
      window.dispatchEvent(new Event('online'))
      await nextTick()
      expect(label()).toBe('Failed to save: Storage is unavailable')
      await vi.advanceTimersByTimeAsync(5000)
      expect(label()).toBe('Saved')
    } finally {
      dispose()
    }
  })
})
