import { reactive } from 'vue'
import { nanoid } from 'nanoid'
import { filename } from '@/utils/path'
import { fromConfig, toConfig, type Files } from '../../common/file'

export type ImageEditComment = {
  id: string
  /** Coordinates relative to the image, in the range 0–1. */
  x: number
  y: number
  content: string
}

export type ImageEditVersion = {
  taskId: string
  instruction: string
  comments: ImageEditComment[]
}

export type RawImageEditConfig = {
  targetId: string
  versions: ImageEditVersion[]
}

export type ImageEditKind = 'costume' | 'backdrop'

export const backdropEditsConfigPath = 'assets/backdrop-edits/index.json'

function cloneComment(comment: ImageEditComment): ImageEditComment {
  return { id: comment.id, x: comment.x, y: comment.y, content: comment.content }
}

function cloneVersion(version: ImageEditVersion): ImageEditVersion {
  return {
    taskId: version.taskId,
    instruction: version.instruction,
    comments: version.comments.map(cloneComment)
  }
}

/** Composes the final prompt sent to image editing from the main instruction and optional local edit points. */
export function composeImageEditInstruction(instruction: string, comments: readonly ImageEditComment[]): string {
  const trimmed = instruction.trim()
  if (comments.length === 0) return trimmed
  return [
    trimmed,
    'Apply the following local edits to the reference image. Coordinates use a 0–999 scale: origin at the top-left, x increases rightward, y increases downward.',
    ...comments.map(
      (comment) => `<point>${Math.round(comment.x * 999)} ${Math.round(comment.y * 999)}</point>: ${comment.content}`
    ),
    'Each coordinate identifies only the part containing that point. Preserve everything else. Do not draw markers, labels, or coordinates.'
  ]
    .filter((line) => line !== '')
    .join('\n')
}

/**
 * Pure persisted model for an in-place AI editing round targeting an existing costume or backdrop.
 * `versionIndex === -1` selects the original asset image; `0..versions.length - 1` selects generated drafts.
 */
export class ImageEdit {
  readonly id: string
  readonly targetId: string
  versions: ImageEditVersion[]
  versionIndex: number

  constructor(targetId: string, versions: ImageEditVersion[] = [], versionIndex = versions.length - 1) {
    this.id = nanoid()
    this.targetId = targetId
    this.versions = versions.map(cloneVersion)
    this.versionIndex =
      this.versions.length === 0 ? -1 : Math.min(Math.max(Math.trunc(versionIndex), -1), this.versions.length - 1)
    return reactive(this) as this
  }

  get currentVersion(): ImageEditVersion | null {
    return this.versions[this.versionIndex] ?? null
  }

  get currentTaskId(): string | null {
    return this.currentVersion?.taskId ?? null
  }

  get canGoPrevious(): boolean {
    return this.versions.length > 0 && this.versionIndex >= 0
  }

  get canGoNext(): boolean {
    return this.versions.length > 0 && this.versionIndex < this.versions.length - 1
  }

  /**
   * Appends a new generated draft version, truncating any redo branch after the current selection.
   * When `replaceCurrent` is true (e.g. retrying after a failed draft), replaces the current entry instead.
   */
  pushVersion(version: ImageEditVersion, replaceCurrent = false) {
    const cutAt = replaceCurrent ? this.versionIndex : this.versionIndex + 1
    this.versions.splice(Math.max(0, cutAt))
    this.versions.push(cloneVersion(version))
    this.versionIndex = this.versions.length - 1
  }

  previousVersion(): boolean {
    if (!this.canGoPrevious) return false
    this.versionIndex -= 1
    return true
  }

  nextVersion(): boolean {
    if (!this.canGoNext) return false
    this.versionIndex += 1
    return true
  }

  export(): RawImageEditConfig {
    return {
      targetId: this.targetId,
      versions: this.versions.map(cloneVersion)
    }
  }

  static load(config: RawImageEditConfig): ImageEdit {
    const versions = Array.isArray(config.versions)
      ? config.versions.map((v) => ({
          taskId: v.taskId,
          instruction: v.instruction ?? '',
          comments: Array.isArray(v.comments) ? v.comments.map(cloneComment) : []
        }))
      : []
    return new ImageEdit(config.targetId, versions, versions.length - 1)
  }

  static async loadAll(files: Files, configPath: string): Promise<ImageEdit[]> {
    const configFile = files[configPath]
    if (configFile == null) return []
    const raw = (await toConfig(configFile)) as { edits?: RawImageEditConfig[] }
    if (!Array.isArray(raw.edits)) return []
    return raw.edits.filter((c) => typeof c?.targetId === 'string').map((c) => ImageEdit.load(c))
  }

  static exportAll(edits: readonly ImageEdit[], configPath: string): Files {
    if (edits.length === 0) return {}
    return {
      [configPath]: fromConfig(filename(configPath), {
        edits: edits.map((e) => e.export())
      })
    }
  }
}
