import { computed, toValue, type WatchSource } from 'vue'
import { useI18n } from '@/utils/i18n'
import { QueryMode, useQuery } from '@/utils/query'
import { useRegisterLoading } from '@/utils/readiness'
import type { Files } from '@/models/common/file'
import { mainLessonFilePath, type PlaygroundLessonProject } from '@/models/playground-lesson/project'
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

  private files = computed(() => ({ [mainLessonFilePath]: this.project.exportFiles()[mainLessonFilePath] }))
  private editAction = { name: { en: 'Update program', zh: '修改程序' }, mergeable: true }
  private codeOwner: ICodeOwner = {
    id: mainLessonFilePath,
    name: { en: 'Program', zh: '程序' },
    getTextDocumentId: () => getTextDocumentId(mainLessonFilePath),
    getCode: () => this.project.lessonCode,
    setCode: (code, kind) => {
      if (kind === CodeChangeKind.User) {
        void this.history.doAction(this.editAction, () => this.project.setLessonCode(code))
      } else {
        this.project.setLessonCode(code)
      }
    }
  }

  constructor(
    private project: PlaygroundLessonProject,
    private history: History
  ) {}

  getCodeFiles() {
    return [mainLessonFilePath]
  }

  getCodeOwner(path: string) {
    return path === mainLessonFilePath ? this.codeOwner : null
  }

  exportFiles(): Files {
    return this.files.value
  }
}

/** The Lesson Editor owns this session; program views only attach their UI to it. */
export function useLessonCodeEditor(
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
  // Keep the Lesson program editor local; app-wide consumers still depend on the embedded SPX editor.
  // Track migration to explicit workspace dependencies: https://github.com/goplus/builder/issues/3635
  useProvideCodeEditor(query.data, { appWide: false })
  return query
}
