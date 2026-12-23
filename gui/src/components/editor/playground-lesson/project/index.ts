/**
 * Project Editor hosts for the learner project embedded in a lesson, by project type. Supporting another type means
 * adding a host here and to the `type` union in `models/playground-lesson/project.ts`.
 */
import type { QueryRet } from '@/utils/query'
import type { IScopedRouter } from '@/utils/route'
import type { ComponentDefinition } from '@/utils/types'
import type { GameProject } from '@/models/game/project'
import type { PlaygroundLessonProjectConfig } from '@/models/playground-lesson/project'
import type { EditorState } from '@/components/editor/game/editor-state'
import type { CodeEditor } from '@/components/xgo-code-editor'
import type { History } from '@/components/editor/common/history'
import SpxProjectEditorHost from './SpxProjectEditorHost.vue'

export type TutorialProjectType = PlaygroundLessonProjectConfig['project']['type']

export type ProjectEditorHostProps = {
  /** The learner project to edit, already loaded. A new instance re-creates the editor state. */
  project: GameProject
  /** Navigation scoped to the embedded project editor. */
  router: IScopedRouter
  /** Where the edits of the project are recorded, together with those of the rest of the lesson. */
  history: History
  /**
   * Whether the project is the open document. While inactive, the editor UI is unmounted and the editor state
   * (selection, ...) is kept alive but detached from the route.
   */
  active: boolean
}

/** Exposed by each embedded project editor host. */
export type ProjectEditorHost = {
  initQuery: QueryRet<EditorState>
  editorQuery: QueryRet<CodeEditor>
}

type ProjectEditorHostComponent = ComponentDefinition<ProjectEditorHostProps, {}, ProjectEditorHost>

const projectEditorHosts: Record<TutorialProjectType, ProjectEditorHostComponent> = {
  spx: SpxProjectEditorHost
}

export function getProjectEditorHost(type: TutorialProjectType): ProjectEditorHostComponent {
  // The `Record` type promises a host for every type, but `type` comes from the lesson's `index.json`, which is not
  // validated against the union.
  const host = projectEditorHosts[type]
  if (host == null) throw new Error(`unsupported project type: ${type}`)
  return host
}
