import { nextTick } from 'vue'
import { ActionException, DefaultException } from '@/utils/exception'
import { generateReleaseName } from '@/models/project'
import { ProjectType, Visibility } from '@/apis/project'
import { ApiException, ApiExceptionCode } from '@/apis/common/exception'
import { createProjectRelease } from '@/apis/project-release'
import { validateGuidedCourseEntrypoint } from '@/components/course/guided-entrypoint'
import { updateProjectMetadata, writeProject } from '@/components/project/common/write'
import { xbpHelpers } from '@/models/common/xbp'
import { EditingMode, type Editing } from '@/components/editor/common/editing'
import type { GuidedCourseProject } from '@/models/guided-course/project'
import type { PlaygroundCourseProject } from '@/models/playground-course/project'

export type CourseProject = GuidedCourseProject | PlaygroundCourseProject

export function useCourseProjectDraft(project: CourseProject, editing: Editing) {
  const signal = editing.getSignal()

  async function publish(description: string) {
    await nextTick()
    await editing.flushSaving()
    await writeProject(project, editing, async (applyWriteMetadata) => {
      const { owner, name, visibility } = project.metadata
      if (owner == null || name == null) throw new Error('Expected a saved course project')
      if (project.type === ProjectType.GuidedCourse) {
        const error = validateGuidedCourseEntrypoint(project.entrypoint)
        if (error != null) throw new DefaultException(error)
      }

      const wasPrivate = visibility === Visibility.Private
      const revision = project.revision
      if (revision == null) throw new Error('Expected a saved course revision')
      let publishedRevision = revision
      if (wasPrivate) {
        const updated = await updateProjectMetadata(project, { visibility: Visibility.Public })
        applyWriteMetadata(updated)
        publishedRevision = updated.revision
      }
      try {
        const release = await createProjectRelease(
          owner,
          name,
          { name: generateReleaseName(), description, expectedProjectRevision: publishedRevision },
          signal
        )
        signal.throwIfAborted()
        applyWriteMetadata({
          revision: release.projectRevision,
          releaseCount: (project.metadata.releaseCount ?? 0) + 1
        })
      } catch (error) {
        if (
          !wasPrivate ||
          (error instanceof ApiException && error.code === ApiExceptionCode.errorProjectStateMismatch)
        ) {
          throw error
        }
        throw new ActionException(error, {
          en: 'the course is now public, but the release was not confirmed. Try publishing again',
          zh: '课程已公开，但本次发布未获确认。请重试发布'
        })
      }
    })
  }

  async function updateInfo({ displayName, thumbnail }: { displayName?: string; thumbnail?: string }) {
    await writeProject(project, editing, async (applyWriteMetadata) => {
      const { displayName: currentTitle, thumbnail: currentThumbnail } = project.metadata
      const titleChanged = displayName != null && displayName !== currentTitle
      const thumbnailChanged = thumbnail != null && thumbnail !== (currentThumbnail?.meta.universalUrl ?? '')
      if (!titleChanged && !thumbnailChanged) return
      applyWriteMetadata(
        await updateProjectMetadata(project, {
          ...(titleChanged && { displayName }),
          ...(thumbnailChanged && { thumbnail })
        })
      )
    })
  }

  /** Load the imported draft locally and let autosave persist its files and portable metadata. */
  function replaceFromXbp(file: File) {
    const load = async () => {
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
        editing.markDirty()
      })
    }
    return editing.mode === EditingMode.EffectFree ? load() : editing.writeToCloud(load)
  }

  async function makePrivate() {
    await writeProject(project, editing, async (applyWriteMetadata) => {
      if (project.metadata.visibility === Visibility.Private) return
      applyWriteMetadata(await updateProjectMetadata(project, { visibility: Visibility.Private }))
    })
  }

  return {
    publish,
    makePrivate,
    updateInfo,
    replaceFromXbp
  }
}
