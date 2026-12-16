import { computed, toValue, type WatchSource } from 'vue'
import { useI18n } from '@/utils/i18n'
import { QueryMode, useQuery } from '@/utils/query'
import { useRegisterLoading } from '@/utils/readiness'
import type { Files } from '@/models/common/file'
import { mainCourseFilePath, type PlaygroundLessonProject } from '@/models/playground-lesson/project'
import type { History } from '@/components/editor/common/history'
import {
  CodeChangeKind,
  CodeEditor,
  loadMonaco,
  useProvideCodeEditor,
  getTextDocumentId,
  type ICodeOwner,
  type IXGoProject
} from '@/components/xgo-code-editor'
import { XGoLSPClient } from '@/components/xgo-code-editor/lsp/xgo-lsp-client'

import { tutorialClassFramework, tutorialSupportedDirectImports } from './class-framework'

export class TutorialCodeEditorProject implements IXGoProject {
  readonly classFramework = tutorialClassFramework
  readonly supportedDirectImports = tutorialSupportedDirectImports

  private files = computed(() => ({ [mainCourseFilePath]: this.project.exportFiles()[mainCourseFilePath] }))
  private editAction = { name: { en: 'Update program', zh: '修改程序' }, mergeable: true }
  private codeOwner: ICodeOwner = {
    id: mainCourseFilePath,
    name: { en: 'Program', zh: '程序' },
    getTextDocumentId: () => getTextDocumentId(mainCourseFilePath),
    getCode: () => this.project.courseCode,
    setCode: (code, kind) => {
      if (kind === CodeChangeKind.User) {
        void this.history.doAction(this.editAction, () => this.project.setCourseCode(code))
      } else {
        this.project.setCourseCode(code)
      }
    }
  }

  constructor(
    private project: PlaygroundLessonProject,
    private history: History
  ) {}

  getCodeFiles() {
    return [mainCourseFilePath]
  }

  getCodeOwner(path: string) {
    return path === mainCourseFilePath ? this.codeOwner : null
  }

  exportFiles(): Files {
    return this.files.value
  }
}

/** The Course Editor owns this session; program views only attach their UI to it. */
export function useCourseCodeEditor(
  sessionSource: WatchSource<{ project: PlaygroundLessonProject; history: History } | null>
) {
  const lang = useI18n().lang.value
  const query = useQuery({
    queryFn: async ({ signal }) => {
      const session = toValue(sessionSource)
      if (session == null) return null
      const { project, history } = session
      const monaco = await loadMonaco(lang)
      signal.throwIfAborted()
      const editorProject = new TutorialCodeEditorProject(project, history)
      const lspClient = new XGoLSPClient(editorProject)
      const editor = new CodeEditor({ project: editorProject, history, monaco, lspClient })
      editor.disposeOnSignal(signal)
      lspClient.init()
      // Initialize documents with the session rather than from a view.
      for (const path of editorProject.getCodeFiles()) editor.getTextDocument(getTextDocumentId(path))
      return editor
    },
    failureSummaryMessage: { en: 'Failed to load code editor', zh: '加载代码编辑器失败' },
    mode: QueryMode.BlockingRefresh
  })
  useRegisterLoading(query.isLoading)
  // Keep the Course program editor local; app-wide consumers still depend on the embedded SPX editor.
  // Track migration to explicit workspace dependencies: https://github.com/goplus/builder/issues/3635
  useProvideCodeEditor(query.data, { appWide: false })
  return query
}
