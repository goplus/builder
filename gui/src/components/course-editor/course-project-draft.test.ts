import { effectScope, nextTick } from 'vue'
import * as cloud from '@/models/common/cloud'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiException, ApiExceptionCode } from '@/apis/common/exception'
import { ProjectType, Visibility, updateProject, type ProjectData } from '@/apis/project'
import { createProjectRelease } from '@/apis/project-release'
import { fromConfig, fromText, toConfig } from '@/models/common/file'
import { xbpHelpers } from '@/models/common/xbp'
import { GuidedCourseProject } from '@/models/guided-course/project'
import { PlaygroundCourseProject } from '@/models/playground-course/project'
import { SavingState } from '@/components/editor/editing'
import { readVideoDimensions } from '@/utils/video'
import { useCourseProjectDraft } from './course-project-draft'
import { createStarterCourseFiles } from './starter'

const { invalidateCourses } = vi.hoisted(() => ({ invalidateCourses: vi.fn() }))
vi.mock('@/stores/course-series', () => ({ useCourseChangesInSeries: () => ({ updated: vi.fn(), invalidateCourses }) }))
vi.mock('@/apis/project', async (original) => ({
  ...(await original<typeof import('@/apis/project')>()),
  updateProject: vi.fn()
}))
vi.mock('@/apis/project-release', () => ({ createProjectRelease: vi.fn(), generateReleaseName: () => 'v1.0.0' }))
vi.mock('@/utils/video', () => ({ readVideoDimensions: vi.fn() }))

describe('course draft persistence', () => {
  beforeEach(() => {
    vi.mocked(createProjectRelease, { partial: true }).mockImplementation(async (_owner, _name, params) => ({
      projectRevision: params.expectedProjectRevision + 1
    }))
  })
  afterEach(() => vi.resetAllMocks())

  function setup(visibility: Visibility) {
    const project = new GuidedCourseProject()
    project.setEntrypoint('/tutorials')
    project.setMetadata({ owner: 'alice', name: 'lesson', revision: 1, releaseCount: 0, visibility })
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

  it('automatically retries a failed save and stops retrying when the editor closes', async () => {
    vi.useFakeTimers()
    const upload = vi.spyOn(cloud, 'saveFiles').mockResolvedValue({ fileCollection: {}, fileCollectionHash: '' })
    const { project, draft, dispose } = setup(Visibility.Private)
    try {
      vi.mocked(updateProject)
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValueOnce({
          owner: 'alice',
          name: 'lesson',
          visibility: Visibility.Private,
          revision: 2
        } as ProjectData)
      project.setPrompt('New instructions')
      await nextTick()
      await vi.advanceTimersByTimeAsync(1000)
      expect(draft.saving.value.state).toBe(SavingState.Failed)
      await vi.advanceTimersByTimeAsync(5000)
      expect(updateProject).toHaveBeenCalledTimes(2)
      expect(draft.saving.value.state).toBe(SavingState.Completed)
      expect(draft.dirty.value).toBe(false)

      vi.mocked(updateProject).mockRejectedValueOnce(new Error('offline'))
      project.setPrompt('More instructions')
      await nextTick()
      await vi.advanceTimersByTimeAsync(1000)
      expect(draft.saving.value.state).toBe(SavingState.Failed)
      dispose()
      await vi.advanceTimersByTimeAsync(5000)
      expect(updateProject).toHaveBeenCalledTimes(3)
    } finally {
      if (!project.isDisposed) dispose()
      upload.mockRestore()
      vi.useRealTimers()
    }
  })

  it.each([
    { result: 'available', dimensions: { width: 640, height: 360 } },
    { result: 'unavailable', dimensions: null }
  ])('autosaves an existing Playground video when its dimensions are $result', async ({ dimensions }) => {
    const project = new PlaygroundCourseProject()
    const scope = effectScope()
    const manifestPath = 'assets/videos/intro/index.json'
    const manifest = { path: 'video.mp4', builder_id: 'intro' }
    const upload = vi.spyOn(cloud, 'saveFiles').mockResolvedValue({ fileCollection: {}, fileCollectionHash: '' })
    try {
      await project.loadFiles({
        ...createStarterCourseFiles({ 'assets/index.json': fromConfig('index.json', {}) }),
        [manifestPath]: fromConfig('index.json', manifest),
        'assets/videos/intro/video.mp4': fromText('video.mp4', 'video')
      })
      project.setMetadata({ owner: 'alice', name: 'lesson', revision: 1 })
      scope.run(() => useCourseProjectDraft(project))
      if (dimensions) vi.mocked(readVideoDimensions).mockResolvedValue(dimensions)
      else vi.mocked(readVideoDimensions).mockRejectedValue(new Error('Video metadata unavailable'))
      vi.mocked(updateProject).mockResolvedValue({ revision: 2 } as ProjectData)

      vi.useFakeTimers()
      project.setCourseCode('onStart => { showVideo "intro" }')
      await nextTick()
      await vi.advanceTimersByTimeAsync(1000)

      expect(readVideoDimensions).toHaveBeenCalledOnce()
      expect(updateProject).toHaveBeenCalledOnce()
      expect(await toConfig(upload.mock.calls[0][0][manifestPath]!)).toEqual({ ...manifest, ...dimensions })
    } finally {
      scope.stop()
      project.dispose()
      upload.mockRestore()
      vi.useRealTimers()
    }
  })

  it('saves an incomplete Guided draft and rejects publication before making it public', async () => {
    const { project, draft, dispose } = setup(Visibility.Private)
    try {
      project.setEntrypoint('')
      vi.mocked(updateProject).mockResolvedValue({
        owner: 'alice',
        name: 'lesson',
        visibility: Visibility.Private,
        revision: 2
      } as ProjectData)
      await draft.flush()
      expect(draft.dirty.value).toBe(false)
      expect(updateProject).toHaveBeenCalledOnce()
      await expect(draft.publish('New instructions')).rejects.toThrow()
      expect(updateProject).toHaveBeenCalledOnce()
      expect(project.metadata.visibility).toBe(Visibility.Private)
      expect(createProjectRelease).not.toHaveBeenCalled()
    } finally {
      dispose()
    }
  })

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
      const publishing = draft.publish('Explain the landing step')
      expect(createProjectRelease).not.toHaveBeenCalled()
      finishAutosave({ owner: 'alice', name: 'lesson', visibility: Visibility.Public, revision: 2 } as ProjectData)
      await Promise.all([saving, publishing])
      expect(updateProject).toHaveBeenCalledTimes(2)
      const inputs = vi.mocked(updateProject).mock.calls.map(([, , params]) => params.files!['prompt.md'])
      expect(inputs[0]).not.toEqual(inputs[1])
      expect(createProjectRelease).toHaveBeenCalledWith(
        'alice',
        'lesson',
        expect.objectContaining({ expectedProjectRevision: 3, description: 'Explain the landing step' }),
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
      await expect(draft.publish('New instructions')).rejects.toThrow('offline')
      expect(createProjectRelease).not.toHaveBeenCalled()
      expect(draft.dirty.value).toBe(true)
      expect(draft.saving.value.state).toBe(SavingState.Failed)
      vi.mocked(updateProject).mockResolvedValueOnce({
        owner: 'alice',
        name: 'lesson',
        visibility: Visibility.Public,
        revision: 2
      } as ProjectData)
      await draft.publish('New instructions')
      expect(updateProject).toHaveBeenLastCalledWith(
        'alice',
        'lesson',
        expect.objectContaining({ visibility: Visibility.Public }),
        expect.any(AbortSignal)
      )
      expect(createProjectRelease).toHaveBeenCalledWith(
        'alice',
        'lesson',
        expect.objectContaining({ expectedProjectRevision: 2 }),
        expect.any(AbortSignal)
      )
      expect(draft.dirty.value).toBe(false)
      expect(draft.saving.value.state).toBe(SavingState.Completed)
    } finally {
      dispose()
    }
  })

  it('updates only changed course details after success and leaves unsaved files alone', async () => {
    const { project, draft, dispose } = setup(Visibility.Private)
    try {
      const oldUrl = 'kodo://bucket/old.png'
      const newUrl = 'kodo://bucket/new.webp'
      project.setMetadata({ displayName: 'Lesson', thumbnail: cloud.createFileWithUniversalUrl(oldUrl) })
      const oldThumbnail = project.metadata.thumbnail
      project.setPrompt('Unfinished edits')
      const editedFiles = project.exportFiles()
      await draft.updateInfo({ displayName: 'Lesson', thumbnail: oldUrl })
      expect(updateProject).not.toHaveBeenCalled()
      vi.mocked(updateProject).mockRejectedValueOnce(new Error('offline'))
      await expect(draft.updateInfo({ displayName: 'Lesson', thumbnail: newUrl })).rejects.toThrow('offline')
      expect(project.metadata.thumbnail).toBe(oldThumbnail)
      expect(project.metadata.revision).toBe(1)
      const saved = { visibility: Visibility.Private, releaseCount: 0, revision: 2, thumbnail: newUrl } as ProjectData
      vi.mocked(updateProject).mockResolvedValueOnce(saved)
      await draft.updateInfo({ displayName: 'Lesson', thumbnail: newUrl })
      expect(vi.mocked(updateProject).mock.lastCall?.[2]).toEqual({ thumbnail: newUrl, expectedRevision: 1 })
      expect(project.metadata.thumbnail?.meta.universalUrl).toBe(newUrl)
      expect(project.metadata.thumbnail?.type).toBe('image/webp')
      expect(project.metadata.displayName).toBe('Lesson')
      expect(project.metadata.revision).toBe(2)
      expect(draft.dirty.value).toBe(true)
      expect(project.exportFiles()).toBe(editedFiles)
      vi.mocked(updateProject).mockResolvedValueOnce({ ...saved, thumbnail: '', revision: 3 })
      await draft.updateInfo({ displayName: 'Lesson', thumbnail: '' })
      expect(project.metadata.thumbnail).toBeNull()
    } finally {
      dispose()
    }
  })

  it('saves a title after an in-flight file save and publishes the resulting revision', async () => {
    const { project, draft, dispose } = setup(Visibility.Public)
    try {
      project.setMetadata({ displayName: 'Lesson' })
      const saved = {
        owner: 'alice',
        name: 'lesson',
        visibility: Visibility.Public,
        releaseCount: 0,
        revision: 2
      } as ProjectData
      let finishSave!: (value: ProjectData) => void
      vi.mocked(updateProject)
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              finishSave = resolve
            })
        )
        .mockResolvedValueOnce({ ...saved, displayName: 'Landing', revision: 3 })
      project.setPrompt('Ready to land')
      const saving = draft.flush()
      await vi.waitFor(() => expect(updateProject).toHaveBeenCalledOnce())
      const renaming = draft.updateInfo({ displayName: 'Landing', thumbnail: '' })
      const publishing = draft.publish('Updated lesson')
      expect(updateProject).toHaveBeenCalledOnce()
      expect(createProjectRelease).not.toHaveBeenCalled()
      finishSave(saved)
      await Promise.all([saving, renaming, publishing])
      expect(updateProject).toHaveBeenCalledTimes(2)
      expect(vi.mocked(updateProject).mock.lastCall?.[2]).toEqual({ displayName: 'Landing', expectedRevision: 2 })
      expect(project.metadata.displayName).toBe('Landing')
      expect(createProjectRelease).toHaveBeenCalledWith(
        'alice',
        'lesson',
        expect.objectContaining({ expectedProjectRevision: 3 }),
        expect.any(AbortSignal)
      )
      expect(draft.dirty.value).toBe(false)
    } finally {
      dispose()
    }
  })

  it('makes the course private without saving pending edits and retries a failed visibility change', async () => {
    const { project, draft, dispose } = setup(Visibility.Public)
    try {
      project.setPrompt('Work in progress')
      vi.mocked(updateProject)
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValueOnce({ visibility: Visibility.Private, revision: 2, releaseCount: 4 } as ProjectData)
      await expect(draft.makePrivate()).rejects.toThrow('offline')
      expect(project.metadata).toMatchObject({ visibility: Visibility.Public, revision: 1 })
      await Promise.all([draft.makePrivate(), draft.makePrivate()])
      expect(updateProject).toHaveBeenCalledTimes(2)
      expect(updateProject).toHaveBeenLastCalledWith(
        'alice',
        'lesson',
        { visibility: Visibility.Private, expectedRevision: 1 },
        expect.any(AbortSignal)
      )
      expect(project.metadata).toMatchObject({ visibility: Visibility.Private, revision: 2, releaseCount: 4 })
      expect(draft.dirty.value).toBe(true)
      vi.mocked(updateProject).mockResolvedValueOnce({
        visibility: Visibility.Private,
        revision: 3,
        releaseCount: 4
      } as ProjectData)
      await draft.flush()
      expect(vi.mocked(updateProject).mock.lastCall?.[2]).toEqual({ files: expect.any(Object), expectedRevision: 2 })
      expect(draft.dirty.value).toBe(false)
    } finally {
      dispose()
    }
  })

  it('waits for the release before applying a requested visibility change', async () => {
    const { project, draft, dispose } = setup(Visibility.Public)
    try {
      let finishRelease!: () => void
      const release = new Promise<void>((resolve) => {
        finishRelease = resolve
      })
      vi.mocked(createProjectRelease).mockImplementationOnce(async () => {
        await release
        return { id: 'first', projectRevision: 2 } as Awaited<ReturnType<typeof createProjectRelease>>
      })
      vi.mocked(updateProject).mockResolvedValueOnce({
        visibility: Visibility.Private,
        revision: 3,
        releaseCount: 1
      } as ProjectData)
      const publishing = draft.publish('First release')
      const makingPrivate = draft.makePrivate()
      await vi.waitFor(() => expect(createProjectRelease).toHaveBeenCalledOnce())
      expect(updateProject).not.toHaveBeenCalled()
      expect(project.metadata.releaseCount).toBe(0)
      finishRelease()
      await Promise.all([publishing, makingPrivate])
      expect(vi.mocked(updateProject).mock.lastCall?.[2].expectedRevision).toBe(2)
      expect(project.metadata).toMatchObject({ visibility: Visibility.Private, revision: 3, releaseCount: 1 })
      expect(invalidateCourses).toHaveBeenCalledOnce()
    } finally {
      dispose()
    }
  })

  it('stops cloud writes when a concurrent edit prevents the first release', async () => {
    const { project, draft, dispose } = setup(Visibility.Private)
    try {
      vi.mocked(updateProject).mockResolvedValueOnce({
        owner: 'alice',
        name: 'lesson',
        visibility: Visibility.Public,
        revision: 2,
        releaseCount: 0
      } as ProjectData)
      const stale = new ApiException(ApiExceptionCode.errorProjectStateMismatch, 'stale revision', {
        req: new Request('https://example.test/projects/alice/lesson/releases')
      })
      vi.mocked(createProjectRelease).mockRejectedValueOnce(stale)
      await expect(draft.publish('First release')).rejects.toBe(stale)
      await expect(draft.makePrivate()).rejects.toBe(stale)
      expect(updateProject).toHaveBeenCalledOnce()
      expect(project.metadata).toMatchObject({ revision: 2, releaseCount: 0, visibility: Visibility.Public })
      expect(draft.saving.value).toMatchObject({ state: SavingState.Failed, error: stale })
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
        revision: 8,
        releaseCount: 0
      } as ProjectData)
      vi.mocked(createProjectRelease).mockRejectedValueOnce(new Error('service unavailable'))
      await expect(draft.publish('New instructions')).rejects.toThrow('the course is now public')
      expect(project.metadata.visibility).toBe(Visibility.Public)
      expect(project.metadata.revision).toBe(8)
      expect(project.metadata.releaseCount).toBe(0)
      await draft.publish('Updated instructions after retry')
      expect(updateProject).toHaveBeenCalledOnce()
      expect(createProjectRelease).toHaveBeenLastCalledWith(
        'alice',
        'lesson',
        expect.objectContaining({ expectedProjectRevision: 8, description: 'Updated instructions after retry' }),
        expect.any(AbortSignal)
      )
      expect(project.metadata.releaseCount).toBe(1)
    } finally {
      dispose()
    }
  })
  it('rejects invalid imports and keeps a valid imported draft for retry after save failure', async () => {
    const { draft, project, dispose } = setup(Visibility.Public)
    try {
      project.setPrompt('Unsaved work')
      project.setMetadata({ displayName: 'Original', description: 'Original summary', releaseCount: 3 })
      const info = { displayName: 'Imported', type: ProjectType.GuidedCourse }
      const validFiles = {
        'index.json': fromConfig('index.json', { entrypoint: '/' }),
        'prompt.md': fromText('prompt.md', 'Imported prompt')
      }
      const wrongType = await xbpHelpers.save({
        metadata: { ...info, type: ProjectType.PlaygroundCourse },
        files: validFiles
      })
      await expect(draft.replaceFromXbp(wrongType)).rejects.toThrow('same course type')
      const incomplete = await xbpHelpers.save({ metadata: info, files: { 'index.json': validFiles['index.json'] } })
      await expect(draft.replaceFromXbp(incomplete)).rejects.toThrow('prompt.md')
      expect(updateProject).not.toHaveBeenCalled()

      const file = await xbpHelpers.save({ metadata: info, files: validFiles })
      expect(project.prompt).toBe('Unsaved work')
      await draft.replaceFromXbp(file)
      expect(updateProject).not.toHaveBeenCalled()
      vi.mocked(updateProject).mockRejectedValueOnce(new Error('Server rejected the update'))
      await expect(draft.flush()).rejects.toThrow('Server rejected')
      expect(project.metadata).toMatchObject({
        name: 'lesson',
        displayName: 'Imported',
        description: '',
        visibility: Visibility.Public,
        releaseCount: 3,
        revision: 1
      })
      expect(project.prompt).toBe('Imported prompt')
      expect(draft.dirty.value).toBe(true)
      vi.mocked(updateProject).mockResolvedValueOnce({
        visibility: Visibility.Public,
        releaseCount: 3,
        revision: 2
      } as ProjectData)
      await draft.flush()
      expect(vi.mocked(updateProject).mock.lastCall?.[2].files?.['prompt.md']).toContain('Imported')
    } finally {
      dispose()
    }
  })

  it('saves a metadata-only import and preserves the current release state', async () => {
    const { draft, project, dispose } = setup(Visibility.Private)
    try {
      project.setPrompt('Take off')
      vi.mocked(updateProject).mockResolvedValueOnce({
        visibility: Visibility.Private,
        revision: 2,
        releaseCount: 0
      } as ProjectData)
      await draft.flush()
      vi.mocked(updateProject).mockClear()
      const info = {
        type: ProjectType.GuidedCourse,
        displayName: 'Flight',
        aiDescription: 'AI summary',
        aiDescriptionHash: 'hash'
      }
      const file = await xbpHelpers.save({
        metadata: info,
        files: {
          'index.json': fromConfig('index.json', { entrypoint: '/tutorials' }),
          'prompt.md': fromText('prompt.md', 'Take off')
        }
      })
      let resolveWrite!: (value: ProjectData) => void
      vi.mocked(updateProject).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveWrite = resolve
          })
      )
      await draft.replaceFromXbp(file)
      expect(draft.dirty.value).toBe(true)
      expect(updateProject).not.toHaveBeenCalled()
      const flushing = draft.flush()
      await vi.waitFor(() => expect(updateProject).toHaveBeenCalledOnce())
      expect(project.metadata.displayName).toBe('Flight')
      resolveWrite({
        owner: 'alice',
        name: 'lesson',
        displayName: 'Flight',
        visibility: Visibility.Private,
        revision: 2,
        releaseCount: 0,
        extraSettings: {},
        instructions: '',
        description: ''
      } as ProjectData)
      await flushing
      expect(updateProject).toHaveBeenCalledOnce()
      expect(project.prompt).toBe('Take off')
      expect(draft.dirty.value).toBe(false)
      expect(project.metadata).toMatchObject({
        owner: 'alice',
        name: 'lesson',
        displayName: 'Flight',
        visibility: Visibility.Private,
        releaseCount: 0,
        revision: 2
      })
      project.setPrompt('Take off again')
      vi.mocked(updateProject).mockResolvedValueOnce({
        visibility: Visibility.Private,
        releaseCount: 0,
        revision: 3
      } as ProjectData)
      await draft.flush()
      expect(vi.mocked(updateProject).mock.lastCall?.[2].files).toMatchObject({
        'builder-ai-description.md': expect.any(String),
        'builder-ai-description.hash': expect.any(String)
      })
    } finally {
      dispose()
    }
  })
})
