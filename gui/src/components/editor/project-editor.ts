import { ProjectType } from '@/apis/project'
import type { Metadata, ProjectSerialized } from '@/models/project'

export type EditorProjectData =
  | ProjectSerialized<Metadata>
  | ProjectSerialized<Pick<Metadata, 'type' | 'displayName'> & { id?: never }>

export function isCloudProject(data: EditorProjectData): data is ProjectSerialized<Metadata> {
  return data.metadata.id != null
}

export async function getProjectEditorPageComponent(type: ProjectType) {
  switch (type) {
    case ProjectType.Game:
      return (await import('@/components/editor/game/GameProjectEditorPage.vue')).default
    case ProjectType.GuidedLesson:
      return (await import('@/components/editor/guided-lesson/GuidedLessonProjectEditorPage.vue')).default
    case ProjectType.PlaygroundLesson:
      return (await import('@/components/editor/playground-lesson/PlaygroundLessonProjectEditorPage.vue')).default
    default:
      throw new Error(`Unsupported project type: ${type}`)
  }
}
