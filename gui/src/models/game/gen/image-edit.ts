import type { ImageEditPoint } from '@/apis/aigc'
import { GenVersions, type StoredGenVersions } from './versions'

export const maxImageEditInstructionLength = 2000
export const maxImageEditPointLength = 500
export const maxImageEditPoints = 20

export type ImageEditComment = {
  id: string
  /** Coordinates relative to the image, in the range 0–1. */
  x: number
  y: number
  content: string
}

/** What the user asks to change in one edit. */
export type ImageEditSubmitInput = {
  instruction: string
  comments: ImageEditComment[]
}

export type ImageEditVersion = ImageEditSubmitInput & { taskId: string }

/** Unapplied AI edit drafts of a costume or backdrop. */
export type ImageEdit = GenVersions<ImageEditVersion>

export type RawImageEditConfig = StoredGenVersions<ImageEditVersion> & { targetId: string }

export const backdropEditsConfigPath = 'assets/backdrop-edits/index.json'

type Editable = { id: string; edit: ImageEdit | null; setEdit(edit: ImageEdit): void }

export function exportImageEdits(targets: readonly Editable[]): RawImageEditConfig[] {
  return targets.flatMap(({ id, edit }) => (edit == null ? [] : [{ targetId: id, ...edit.export((v) => v) }]))
}

export function loadImageEdits(targets: readonly Editable[], configs?: RawImageEditConfig[]) {
  if (!Array.isArray(configs)) return
  for (const config of configs) {
    if (!Array.isArray(config?.items) || config.items.length === 0) continue
    targets.find((t) => t.id === config.targetId)?.setEdit(GenVersions.load(config, (v: ImageEditVersion) => v))
  }
}

/** Converts UI comments (0–1) into the 0–999 edit points of the backend image edit API. */
export function toImageEditPoints(comments: readonly ImageEditComment[]): ImageEditPoint[] {
  return comments.map((c) => ({ x: Math.round(c.x * 999), y: Math.round(c.y * 999), instruction: c.content }))
}
