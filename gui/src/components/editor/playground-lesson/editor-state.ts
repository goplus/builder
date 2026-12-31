import { PlaygroundLessonProject } from '@/models/playground-lesson/project'
import { useLessonEditorState } from '../common/lesson/LessonEditorStateProvider.vue'
import type { LessonEditorState } from '../common/lesson/editor-state'

function isPlaygroundLessonEditorState(state: LessonEditorState): state is LessonEditorState<PlaygroundLessonProject> {
  return state.project instanceof PlaygroundLessonProject
}

export function usePlaygroundLessonEditorState() {
  const state = useLessonEditorState()
  if (!isPlaygroundLessonEditorState(state)) throw new Error('Expected Playground Lesson editor state')
  return state
}
