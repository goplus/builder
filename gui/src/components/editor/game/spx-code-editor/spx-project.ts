/**
 * @desc SpxCodeEditorProject — implements IXGoProject for spx projects.
 * This adapter wraps GameProject and exposes the IXGoProject interface
 * consumed by the generic CodeEditor core.
 */

import type { Files } from '@/models/common/file'
import type { GameProject } from '@/models/game/project'
import type { History } from '@/components/editor/common/history'
import type { IXGoProject, ICodeOwner } from '@/components/xgo-code-editor'
import { CodeOwnerStage, CodeOwnerSprite } from './text-document'
import { spxClassFramework, spxSupportedDirectImports } from './lsp/class-framework'

/**
 * Adapts a GameProject to the IXGoProject interface consumed by the generic CodeEditor.
 * All spx-specific project navigation logic lives here.
 */
export class SpxCodeEditorProject implements IXGoProject {
  readonly classFramework = spxClassFramework
  readonly supportedDirectImports = spxSupportedDirectImports

  constructor(
    private project: GameProject,
    private history: History
  ) {}

  getCodeFiles(): string[] {
    const { stage, sprites } = this.project
    return [stage.codeFilePath, ...sprites.map((s) => s.codeFilePath)]
  }

  exportFiles(): Files {
    return this.project.exportGame().files
  }

  getCodeOwner(filePath: string): ICodeOwner | null {
    const { stage, sprites } = this.project
    if (filePath === stage.codeFilePath) {
      return new CodeOwnerStage(() => this.project.stage, this.history)
    }
    const sprite = sprites.find((s) => s.codeFilePath === filePath)
    if (sprite != null) {
      return new CodeOwnerSprite(() => this.project.sprites.find((s) => s.id === sprite.id) ?? null, this.history)
    }
    return null
  }
}
