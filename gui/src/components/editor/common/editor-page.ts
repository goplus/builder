import { ProjectType } from '@/apis/project'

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
