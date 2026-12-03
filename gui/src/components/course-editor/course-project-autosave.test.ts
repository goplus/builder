import { mount } from '@vue/test-utils'
import { defineComponent, h, nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiException, ApiExceptionCode } from '@/apis/common/exception'
import { updateProject, Visibility, type ProjectData } from '@/apis/project'
import EditorAutoSaveStateIcon from '@/components/editor/navbar/EditorAutoSaveStateIcon.vue'
import { saveFiles } from '@/models/common/cloud'
import { GuidedCourseProject } from '@/models/guided-course/project'
import { DefaultException } from '@/utils/exception'
import { createI18n } from '@/utils/i18n'
import { useCourseProjectDraft } from './course-project-draft'

vi.mock('@/stores/course-series', () => ({
  useCourseChangesInSeries: () => ({ updated: vi.fn(), invalidateCourses: vi.fn() })
}))
vi.mock('@/apis/project', async (original) => ({
  ...(await original<typeof import('@/apis/project')>()),
  updateProject: vi.fn()
}))
vi.mock('@/models/common/cloud', async (original) => ({
  ...(await original<typeof import('@/models/common/cloud')>()),
  saveFiles: vi.fn()
}))

function setup() {
  const project = new GuidedCourseProject()
  project.setMetadata({ owner: 'alice', name: 'lesson', revision: 1, visibility: Visibility.Private })
  const wrapper = mount(
    defineComponent({
      setup() {
        const draft = useCourseProjectDraft(project)
        return () => h(EditorAutoSaveStateIcon, { saving: draft.saving.value, conflict: draft.conflict.value })
      }
    }),
    {
      global: {
        plugins: [createI18n({ lang: 'en' })],
        stubs: { UITooltip: { template: '<div><slot name="trigger" /></div>' } }
      }
    }
  )
  return {
    project,
    label: () => wrapper.get('[role="img"]').attributes('aria-label'),
    dispose: () => {
      wrapper.unmount()
      project.dispose()
    }
  }
}

describe('the course auto-save indicator', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.mocked(saveFiles).mockResolvedValue({ fileCollection: {}, fileCollectionHash: '' })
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
      await vi.advanceTimersByTimeAsync(1000)
      expect(label()).toBe('Saving')
      project.setPrompt('Second draft')
      await nextTick()
      expect(label()).toBe('Pending save')
      finishFirst(saved)
      await vi.advanceTimersByTimeAsync(0)
      expect(label()).toBe('Pending save')
      await vi.advanceTimersByTimeAsync(1000)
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
      await vi.advanceTimersByTimeAsync(1000)
      expect(label()).toContain('Auto-save paused')
      project.setPrompt('Keep editing locally')
      await nextTick()
      await vi.advanceTimersByTimeAsync(10000)
      expect(label()).toContain('Auto-save paused')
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
      await vi.advanceTimersByTimeAsync(1000)
      expect(label()).toMatch(/failed.*Retrying.*Storage is unavailable/)
      online.mockReturnValue(false)
      window.dispatchEvent(new Event('offline'))
      await nextTick()
      expect(label()).toBe('No internet connection')
      online.mockReturnValue(true)
      window.dispatchEvent(new Event('online'))
      await nextTick()
      expect(label()).toContain('Retrying')
      await vi.advanceTimersByTimeAsync(5000)
      expect(label()).toBe('Saved')
    } finally {
      dispose()
    }
  })
})
