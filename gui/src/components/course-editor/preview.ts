import { z } from 'zod'
import { DefaultException } from '@/utils/exception'
import type { IScopedRouter } from '@/utils/route'
import { ProjectType } from '@/apis/project'
import type { GuidedCourseProject } from '@/models/guided-course/project'
import type { PlaygroundCourseProject } from '@/models/playground-course/project'

const guidedPreviewKey = 'builder-guided-course-preview'
const guidedPreviewSchema = z.object({
  owner: z.string(),
  id: z.string(),
  name: z.string(),
  seriesID: z.string().nullable(),
  title: z.string(),
  content: z.object({ entrypoint: z.string(), prompt: z.string() })
})

export type GuidedDraftPreview = z.infer<typeof guidedPreviewSchema>

/** Preview the visible draft without waiting for cloud storage or publishing a revision. */
export async function openCourseProjectPreview(
  project: GuidedCourseProject | PlaygroundCourseProject,
  router: IScopedRouter,
  seriesID: string | null = null
) {
  if (project.type === ProjectType.PlaygroundCourse) {
    await router.push(['preview'])
    return
  }

  const entrypoint = project.entrypoint
  if (
    entrypoint !== '' &&
    (!entrypoint.startsWith('/') || new URL(entrypoint, window.location.origin).origin !== window.location.origin)
  )
    throw new DefaultException({
      en: 'enter an XBuilder path starting with /',
      zh: '请输入以 / 开头的 XBuilder 站内路径'
    })
  const { owner, name, id, displayName } = project.metadata
  const snapshot = {
    owner,
    name,
    seriesID,
    id,
    title: displayName,
    content: { entrypoint, prompt: project.prompt }
  }
  // The Guided entrypoint can navigate anywhere in XBuilder. Give it its own tab and Copilot session.
  const preview = window.open('about:blank', '_blank')
  if (preview == null)
    throw new DefaultException({ en: 'allow pop-ups to open the preview', zh: '请允许弹出窗口以打开预览' })
  try {
    preview.opener = null
    preview.sessionStorage.setItem(guidedPreviewKey, JSON.stringify(snapshot))
    preview.location.replace('/course-preview/guided')
  } catch (error) {
    preview.close()
    throw error
  }
}

/** Read the Guided snapshot passed to this preview tab by the author. */
export function takeGuidedDraftPreview(username: string | null) {
  const raw = sessionStorage.getItem(guidedPreviewKey)
  const snapshot = raw == null ? null : guidedPreviewSchema.parse(JSON.parse(raw))
  if (snapshot == null || snapshot.owner !== username)
    throw new DefaultException({ en: 'open the preview from your course editor', zh: '请从你的课程编辑器打开预览' })
  sessionStorage.removeItem(guidedPreviewKey)
  return snapshot
}
