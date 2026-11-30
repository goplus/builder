import { effectScope } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Visibility, updateProject, type ProjectData } from '@/apis/project'
import { createProjectRelease } from '@/apis/project-release'
import { GuidedCourseProject } from '@/models/guided-course/project'
import { useCourseProjectDraft } from './course-project-draft'

vi.mock('@/apis/project', async (original) => ({
  ...(await original<typeof import('@/apis/project')>()),
  updateProject: vi.fn()
}))
vi.mock('@/apis/project-release', () => ({ createProjectRelease: vi.fn(), generateReleaseName: () => 'v1.0.0' }))

describe('course draft persistence', () => {
  afterEach(() => vi.resetAllMocks())

  function setup(visibility: Visibility) {
    const project = new GuidedCourseProject()
    project.setMetadata({ owner: 'alice', name: 'lesson', revision: 1, visibility })
    const scope = effectScope()
    const draft = scope.run(() => useCourseProjectDraft(project))!
    return {
      project,
      draft,
      dispose: () => {
        scope.stop()
        project.dispose()
      }
    }
  }

  it('publishes the edited snapshot even when an older autosave is in flight', async () => {
    const { project, draft, dispose } = setup(Visibility.Public)
    try {
      let finishAutosave!: (value: ProjectData) => void
      vi.mocked(updateProject)
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              finishAutosave = resolve
            })
        )
        .mockResolvedValueOnce({
          owner: 'alice',
          name: 'lesson',
          visibility: Visibility.Public,
          revision: 3
        } as ProjectData)
      project.setPrompt('draft A')
      const saving = draft.flush()
      await vi.waitFor(() => expect(updateProject).toHaveBeenCalledOnce())
      project.setPrompt('draft B')
      const publishing = draft.publish()
      expect(createProjectRelease).not.toHaveBeenCalled()
      finishAutosave({ owner: 'alice', name: 'lesson', visibility: Visibility.Public, revision: 2 } as ProjectData)
      await Promise.all([saving, publishing])
      expect(updateProject).toHaveBeenCalledTimes(2)
      const inputs = vi.mocked(updateProject).mock.calls.map(([, , params]) => params.files!['prompt.md'])
      expect(inputs[0]).not.toEqual(inputs[1])
      expect(createProjectRelease).toHaveBeenCalledWith(
        'alice',
        'lesson',
        expect.objectContaining({ projectRevision: 3 }),
        expect.any(AbortSignal)
      )
      expect(draft.dirty.value).toBe(false)
    } finally {
      dispose()
    }
  })

  it('retains a failed draft and only creates a release after saving it publicly', async () => {
    const { project, draft, dispose } = setup(Visibility.Private)
    try {
      project.setPrompt('unpublished draft')
      vi.mocked(updateProject).mockRejectedValueOnce(new Error('offline'))
      await expect(draft.publish()).rejects.toThrow('offline')
      expect(createProjectRelease).not.toHaveBeenCalled()
      expect(draft.dirty.value).toBe(true)
      expect(draft.failed.value).toBe(true)
      vi.mocked(updateProject).mockResolvedValueOnce({
        owner: 'alice',
        name: 'lesson',
        visibility: Visibility.Public,
        revision: 2
      } as ProjectData)
      await draft.publish()
      expect(updateProject).toHaveBeenLastCalledWith(
        'alice',
        'lesson',
        expect.objectContaining({ visibility: Visibility.Public }),
        expect.any(AbortSignal)
      )
      expect(createProjectRelease).toHaveBeenCalledWith(
        'alice',
        'lesson',
        expect.objectContaining({ projectRevision: 2 }),
        expect.any(AbortSignal)
      )
      expect(draft.dirty.value).toBe(false)
      expect(draft.failed.value).toBe(false)
    } finally {
      dispose()
    }
  })

  it('keeps the saved revision public and reuses it if release creation needs a retry', async () => {
    const { project, draft, dispose } = setup(Visibility.Private)
    try {
      vi.mocked(updateProject).mockResolvedValueOnce({
        owner: 'alice',
        name: 'lesson',
        visibility: Visibility.Public,
        revision: 8
      } as ProjectData)
      vi.mocked(createProjectRelease).mockRejectedValueOnce(new Error('service unavailable'))
      await expect(draft.publish()).rejects.toThrow('the course is now public')
      expect(project.metadata.visibility).toBe(Visibility.Public)
      expect(project.metadata.revision).toBe(8)
      await draft.publish()
      expect(updateProject).toHaveBeenCalledOnce()
      expect(createProjectRelease).toHaveBeenLastCalledWith(
        'alice',
        'lesson',
        expect.objectContaining({ projectRevision: 8 }),
        expect.any(AbortSignal)
      )
    } finally {
      dispose()
    }
  })
})
