import { debounce } from 'lodash'
import { computed, onScopeDispose, shallowRef, watch } from 'vue'
import { getCleanupSignal, mergeSignals } from '@/utils/disposable'
import { ActionException, capture, DefaultException } from '@/utils/exception'
import Mutex from '@/utils/mutex'
import { ProjectType, Visibility, type UpdateProjectParams } from '@/apis/project'
import { ApiException, ApiExceptionCode } from '@/apis/common/exception'
import { useUpdateCourse } from '@/stores/course'
import { useCourseChangesInSeries } from '@/stores/course-series'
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
  const updateCourse = useUpdateCourse()
  const inSeries = useCourseChangesInSeries()
  const writes = new Mutex()
  const conflict = shallowRef<ApiException | null>(null)
  const signal = mergeSignals(project.getSignal(), getCleanupSignal(onScopeDispose))
  const savedFiles = shallowRef(project.exportFiles())
  const importedMetadataPending = shallowRef(false)
  const dirty = computed(() => importedMetadataPending.value || savedFiles.value !== project.exportFiles())
  const lastAttempt = shallowRef<{ files: Files; state: SavingState; error?: unknown }>()
  const saving = computed(() => {
    if (conflict.value != null) return { state: SavingState.Failed, error: conflict.value }
    const files = project.exportFiles()
    if (!dirty.value) return { state: SavingState.Completed }
    // A save of an older snapshot says nothing about the edits waiting behind it.
    if (files === lastAttempt.value?.files) {
      const { state, error } = lastAttempt.value
      return { state, error }
    }
    return { state: SavingState.Pending }
  })

  function writeToCloud<T>(write: () => Promise<T>) {
    return writes.runExclusive(async () => {
      signal.throwIfAborted()
      if (conflict.value != null) throw conflict.value
      try {
        return await write()
      } catch (error) {
        const cause = error instanceof ActionException ? error.cause : error
        if (cause instanceof ApiException && cause.code === ApiExceptionCode.errorProjectStateMismatch) {
          conflict.value = cause
          throw cause
        }
        throw error
      }
    })
  }

  async function update(owner: string, name: string, changes: UpdateProjectParams) {
    signal.throwIfAborted()
    const saved = await updateCourse(owner, name, changes, signal)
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
    if (files === savedFiles.value && !importedMetadataPending.value && !changeVisibility)
      return { owner, name, revision }

    lastAttempt.value = { files, state: SavingState.InProgress }
    try {
      const { fileCollection } = await saveFiles({ ...files, ...createAIDescriptionFiles(metadata) }, signal)
      const importedInfo = importedMetadataPending.value
        ? {
            displayName: metadata.displayName || name,
            thumbnail: metadata.thumbnail == null ? '' : await saveFile(metadata.thumbnail, { signal }),
            description: metadata.description ?? '',
            instructions: metadata.instructions ?? '',
            extraSettings: metadata.extraSettings ?? {}
          }
        : undefined
      const saved = await update(owner, name, {
        ...importedInfo,
        expectedRevision: revision,
        files: fileCollection,
        ...(changeVisibility && { visibility: Visibility.Public })
      })
      importedMetadataPending.value = false
      savedFiles.value = files
      lastAttempt.value = undefined
      return saved
    } catch (error) {
      lastAttempt.value = { files, state: SavingState.Failed, error }
      throw error
    }
  }

  const flush = () => writeToCloud(() => save())
  async function saveInBackground() {
    if (!dirty.value || signal.aborted || conflict.value != null) return
    try {
      await flush()
    } catch (error) {
      if (signal.aborted || conflict.value != null) return
      capture(error, 'Failed to save course draft')
      retry()
    }
  }
  const autosave = debounce(saveInBackground, 1000)
  const retry = debounce(saveInBackground, 5000)
  watch([() => project.exportFiles(), importedMetadataPending], () => {
    retry.cancel()
    autosave()
  })
  onScopeDispose(() => {
    autosave.cancel()
    retry.cancel()
  })

  async function publish(description: string) {
    await writeToCloud(async () => {
      const wasPrivate = project.metadata.visibility === Visibility.Private
      const { owner, name, revision } = await save(true)
      try {
        const release = await createProjectRelease(
          owner,
          name,
          {
            name: generateReleaseName(),
            description,
            expectedProjectRevision: revision
          },
          signal
        ).finally(inSeries.invalidateCourses)
        signal.throwIfAborted()
        project.setMetadata({
          revision: release.projectRevision,
          releaseCount: (project.metadata.releaseCount ?? 0) + 1
        })
      } catch (error) {
        signal.throwIfAborted()
        if (!wasPrivate) throw error
        throw new ActionException(error, {
          en: 'the course is now public, but the release was not confirmed. Try publishing again',
          zh: '课程已公开，但本次发布未获确认。请重试发布'
        })
      }
    })
  }

  async function updateInfo({ displayName, thumbnail }: { displayName: string; thumbnail: string }) {
    await writeToCloud(async () => {
      const { owner, name, revision, thumbnail: currentThumbnail } = project.metadata
      const currentUrl = currentThumbnail == null ? '' : currentThumbnail.meta.universalUrl
      const titleChanged = displayName !== project.metadata.displayName
      const thumbnailChanged = thumbnail !== currentUrl
      if (!titleChanged && !thumbnailChanged) return
      if (owner == null || name == null || revision == null) throw new Error('Expected a saved course project')
      const saved = await update(owner, name, {
        expectedRevision: revision,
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

  /** Load the imported draft locally and let autosave persist its files and portable metadata. */
  function replaceFromXbp(file: File) {
    return writes.runExclusive(async () => {
      const { metadata, files } = await xbpHelpers.load(file)
      if (metadata.type !== project.type) {
        throw new DefaultException({
          en: 'Choose an XBP file of the same course type.',
          zh: '请选择相同课程类型的 XBP 文件。'
        })
      }
      await project.mutex.runExclusive(async () => {
        await project.load(
          {
            files,
            metadata: {
              displayName: metadata.displayName || project.name,
              thumbnail: metadata.thumbnail ?? null,
              description: metadata.description ?? '',
              instructions: metadata.instructions ?? '',
              extraSettings: metadata.extraSettings ?? {},
              aiDescription: metadata.aiDescription,
              aiDescriptionHash: metadata.aiDescriptionHash
            }
          },
          signal
        )
        importedMetadataPending.value = true
        lastAttempt.value = undefined
      })
    })
  }

  async function makePrivate() {
    await writeToCloud(async () => {
      const { owner, name, revision, visibility } = project.metadata
      if (visibility === Visibility.Private) return
      if (owner == null || name == null || revision == null) throw new Error('Expected a saved course project')
      await update(owner, name, { visibility: Visibility.Private, expectedRevision: revision })
    })
  }

  return { dirty, saving, conflict, flush, publish, makePrivate, updateInfo, replaceFromXbp }
}
