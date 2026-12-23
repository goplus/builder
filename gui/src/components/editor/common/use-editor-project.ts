import type { Disposable } from '@/utils/disposable'
import { useQueryV2 } from '@/utils/query'
import type { IProject, Metadata, ProjectSerialized } from '@/models/project'
import { useDirectory } from '../local/context'
import { useCreateEditing } from './editing'
import { useEditorPageNavigationGuard } from './editor-page-navigation'
import { History } from './history'

export function useEditorProject<P extends IProject & Disposable>(
  props: { projectData: ProjectSerialized<Metadata> | null },
  Model: new () => P
) {
  const directory = useDirectory()
  const createEditing = useCreateEditing()
  const projectQuery = useQueryV2({
    queryKey: () => [props.projectData?.metadata.id],
    queryFn: async (ctx) => {
      const { signal } = ctx
      signal.throwIfAborted()
      const project = new Model()
      project.disposeOnSignal(signal)
      const editing = createEditing(project)
      editing.disposeOnSignal(signal)
      let history: History
      if (directory) {
        history = await directory.start(project, Model, signal)
      } else {
        if (!props.projectData) throw new Error('Missing cloud project')
        await editing.loadProject(props.projectData, ctx)
        editing.startEditing()
        history = new History(project)
      }
      return { project, editing, history, key: Symbol() }
    },
    failureSummaryMessage: { en: 'Failed to load project', zh: '加载项目失败' }
  })
  if (!directory) useEditorPageNavigationGuard(() => projectQuery.data.value?.editing ?? null)
  return { directory, projectQuery }
}
