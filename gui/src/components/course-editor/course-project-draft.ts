import { debounce } from 'lodash'
import { computed, onScopeDispose, shallowRef, watch } from 'vue'
import { getCleanupSignal, mergeSignals } from '@/utils/disposable'
import { ActionException, capture, DefaultException } from '@/utils/exception'
import Mutex from '@/utils/mutex'
import { ProjectType, Visibility, updateProject, type UpdateProjectParams } from '@/apis/project'
import { createProjectRelease, generateReleaseName } from '@/apis/project-release'
import { validateGuidedCourseEntrypoint } from '@/components/course/guided-entrypoint'
import { createAIDescriptionFiles } from '@/models/common'
import { createFileWithUniversalUrl, saveFile, saveFiles } from '@/models/common/cloud'
import { xbpHelpers } from '@/models/common/xbp'
import { SavingState } from '@/components/editor/editing'
import type { Files } from '@/models/common/file'
import type { GuidedCourseProject } from '@/models/guided-course/project'
import type { PlaygroundCourseProject } from '@/models/playground-course/project'

export type CourseProject = GuidedCourseProject | PlaygroundCourseProject

/** Serializes writes so that an older autosave cannot replace a later edit or race the release request. */
export function useCourseProjectDraft(project: CourseProject) {
  const writes = new Mutex()
  const signal = mergeSignals(project.getSignal(), getCleanupSignal(onScopeDispose))
  const savedFiles = shallowRef(project.exportFiles())
  const dirty = computed(() => savedFiles.value !== project.exportFiles())
  const lastAttempt = shallowRef<{ files: Files; state: SavingState; error?: unknown }>()
  const saving = computed(() => {
    const files = project.exportFiles()
    if (files === savedFiles.value) return { state: SavingState.Completed }
    // A save of an older snapshot says nothing about the edits waiting behind it.
    if (files === lastAttempt.value?.files) {
      const { state, error } = lastAttempt.value
      return { state, error }
    }
    return { state: SavingState.Pending }
  })

  async function update(owner: string, name: string, changes: UpdateProjectParams) {
    signal.throwIfAborted()
    const saved = await updateProject(owner, name, changes, signal)
    signal.throwIfAborted()
    const { revision, visibility, releaseCount, updatedAt } = saved
    project.setMetadata({ revision, visibility, releaseCount, updatedAt })
    return saved
  }

  async function save(makePublic = false) {
    if (project.type === ProjectType.PlaygroundCourse) {
      await Promise.all(project.videos.map((video) => video.ensureDimensions(signal)))
    }
    // Check the same revision of the files that will be made public.
    const { files, metadata } = await project.mutex.runExclusive(() => {
      signal.throwIfAborted()
      if (makePublic && project.type === ProjectType.GuidedCourse) {
        const error = validateGuidedCourseEntrypoint(project.entrypoint)
        if (error != null) throw new DefaultException(error)
      }
      return { files: project.exportFiles(), metadata: { ...project.metadata } }
    })
    signal.throwIfAborted()
    const { owner, name, revision } = metadata
    if (owner == null || name == null || revision == null) throw new Error('Expected a saved course project')
    const changeVisibility = makePublic && metadata.visibility !== Visibility.Public
    if (files === savedFiles.value && !changeVisibility) return { owner, name, revision }

    lastAttempt.value = { files, state: SavingState.InProgress }
    try {
      const { fileCollection } = await saveFiles({ ...files, ...createAIDescriptionFiles(metadata) }, signal)
      const saved = await update(owner, name, {
        files: fileCollection,
        ...(changeVisibility && { visibility: Visibility.Public })
      })
      savedFiles.value = files
      lastAttempt.value = undefined
      return saved
    } catch (error) {
      lastAttempt.value = { files, state: SavingState.Failed, error }
      throw error
    }
  }

  const flush = () => writes.runExclusive(() => save())
  async function saveInBackground() {
    if (!dirty.value || signal.aborted) return
    try {
      await flush()
    } catch (error) {
      if (signal.aborted) return
      capture(error, 'Failed to save course draft')
      retry()
    }
  }
  const autosave = debounce(saveInBackground, 1000)
  const retry = debounce(saveInBackground, 5000)
  watch(
    () => project.exportFiles(),
    () => {
      retry.cancel()
      autosave()
    }
  )
  onScopeDispose(() => {
    autosave.cancel()
    retry.cancel()
  })

  async function publish(description: string) {
    await writes.runExclusive(async () => {
      const wasPrivate = project.metadata.visibility === Visibility.Private
      const { owner, name, revision } = await save(true)
      try {
        await createProjectRelease(
          owner,
          name,
          {
            name: generateReleaseName(),
            description,
            projectRevision: revision
          },
          signal
        )
      } catch (error) {
        signal.throwIfAborted()
        if (!wasPrivate) throw error
        throw new ActionException(error, {
          en: 'the course is now public, but the release was not confirmed. Try publishing again',
          zh: '课程已公开，但本次发布未获确认。请重试发布'
        })
      }
      signal.throwIfAborted()
      project.setMetadata({ releaseCount: (project.metadata.releaseCount ?? 0) + 1 })
    })
  }

  async function updateInfo({ displayName, thumbnail }: { displayName: string; thumbnail: string }) {
    await writes.runExclusive(async () => {
      const { owner, name, thumbnail: currentThumbnail } = project.metadata
      const currentUrl = currentThumbnail == null ? '' : currentThumbnail.meta.universalUrl
      const titleChanged = displayName !== project.metadata.displayName
      const thumbnailChanged = thumbnail !== currentUrl
      if (!titleChanged && !thumbnailChanged) return
      if (owner == null || name == null) throw new Error('Expected a saved course project')
      const saved = await update(owner, name, {
        ...(titleChanged && { displayName }),
        ...(thumbnailChanged && { thumbnail })
      })
      project.setMetadata({
        ...(titleChanged && { displayName: saved.displayName }),
        ...(thumbnailChanged && {
          thumbnail: saved.thumbnail === '' ? null : createFileWithUniversalUrl(saved.thumbnail)
        })
      })
    })
  }

  /** Replace the editable contents in one cloud write, applying them locally only after that write succeeds. */
  function replaceFromXbp(file: File) {
    return writes.runExclusive(async () => {
      const { owner, name } = project.metadata
      if (owner == null || name == null) throw new Error('Expected a saved course project')
      const { metadata, files } = await xbpHelpers.load(file)
      if (metadata.type !== project.type) {
        throw new DefaultException({
          en: 'Choose an XBP file of the same course type.',
          zh: '请选择相同课程类型的 XBP 文件。'
        })
      }
      await project.mutex.runExclusive(async () => {
        await project.loadFiles(files, signal, async () => {
          const [{ fileCollection }, thumbnail] = await Promise.all([
            saveFiles({ ...files, ...createAIDescriptionFiles(metadata) }, signal),
            metadata.thumbnail == null ? '' : saveFile(metadata.thumbnail, { signal })
          ])
          // XBP metadata is portable. Identity, visibility and releases belong to the destination.
          const saved = await update(owner, name, {
            files: fileCollection,
            displayName: metadata.displayName || name,
            thumbnail,
            description: metadata.description ?? '',
            instructions: metadata.instructions ?? '',
            extraSettings: metadata.extraSettings ?? {}
          })
          project.setMetadata({
            displayName: saved.displayName,
            description: saved.description,
            instructions: saved.instructions,
            extraSettings: saved.extraSettings,
            thumbnail: thumbnail ? metadata.thumbnail : null,
            aiDescription: metadata.aiDescription,
            aiDescriptionHash: metadata.aiDescriptionHash
          })
        })
        savedFiles.value = project.exportFiles()
      })
    })
  }

  async function makePrivate() {
    await writes.runExclusive(async () => {
      const { owner, name, visibility } = project.metadata
      if (visibility === Visibility.Private) return
      if (owner == null || name == null) throw new Error('Expected a saved course project')
      await update(owner, name, { visibility: Visibility.Private })
    })
  }

  return { dirty, saving, flush, publish, makePrivate, updateInfo, replaceFromXbp }
}
