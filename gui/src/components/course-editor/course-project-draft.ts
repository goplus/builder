import { debounce } from 'lodash'
import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { ActionException, capture } from '@/utils/exception'
import Mutex from '@/utils/mutex'
import { Visibility, updateProject } from '@/apis/project'
import { createProjectRelease, generateReleaseName } from '@/apis/project-release'
import { saveFiles } from '@/models/common/cloud'
import type { GuidedCourseProject } from '@/models/guided-course/project'
import type { PlaygroundCourseProject } from '@/models/playground-course/project'

export type CourseProject = GuidedCourseProject | PlaygroundCourseProject

/** Serializes writes so that an older autosave cannot replace a later edit or race the release request. */
export function useCourseProjectDraft(project: CourseProject) {
  const writes = new Mutex()
  const signal = project.getSignal()
  const savedFiles = shallowRef(project.exportFiles())
  const dirty = computed(() => savedFiles.value !== project.exportFiles())
  const failed = ref(false)

  async function save(makePublic = false) {
    const { files, metadata } = await project.export(signal)
    signal.throwIfAborted()
    const { owner, name, revision } = metadata
    if (owner == null || name == null || revision == null) throw new Error('Expected a saved course project')
    const changeVisibility = makePublic && metadata.visibility !== Visibility.Public
    if (files === savedFiles.value && !changeVisibility) return { owner, name, revision }

    try {
      const { fileCollection } = await saveFiles(files, signal)
      signal.throwIfAborted()
      const saved = await updateProject(
        owner,
        name,
        {
          files: fileCollection,
          ...(changeVisibility && { visibility: Visibility.Public })
        },
        signal
      )
      signal.throwIfAborted()
      project.setMetadata({ revision: saved.revision, visibility: saved.visibility, updatedAt: saved.updatedAt })
      savedFiles.value = files
      failed.value = false
      return saved
    } catch (error) {
      failed.value = dirty.value
      throw error
    }
  }

  const flush = () => writes.runExclusive(() => save())
  const autosave = debounce(() => {
    void flush().catch((error) => capture(error, 'Failed to save course draft'))
  }, 1000)
  watch(
    () => project.exportFiles(),
    () => {
      failed.value = false
      autosave()
    }
  )
  onScopeDispose(() => autosave.cancel())

  async function publish() {
    await writes.runExclusive(async () => {
      const wasPrivate = project.metadata.visibility === Visibility.Private
      const { owner, name, revision } = await save(true)
      try {
        await createProjectRelease(
          owner,
          name,
          {
            name: generateReleaseName(),
            description: `Course revision ${revision}`,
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
    })
  }

  return { dirty, failed, flush, publish }
}
