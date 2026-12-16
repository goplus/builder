import { getExtFromMime, imgExts, isSvgMimeType } from '@/utils/file'
import { toPng } from '@/utils/img'
import { extname, stripExt } from '@/utils/path'
import { DefaultException } from '@/utils/exception'
import { fromBlob, getImageSize, toNativeFile, type File, type Files } from '../../common/file'

export const referenceImageExts = imgExts.filter((ext) => ext !== 'svg')

export type ReferenceImageSelection =
  | {
      type: 'costume'
      costumeId: string
    }
  | {
      type: 'local-image'
      file: File
    }
  | null

export type StoredReferenceImageSelection =
  | { type: 'costume'; costumeId: string }
  | { type: 'local-image'; filePath: string }
  | null

function getImageExtension(file: File) {
  return getExtFromMime(file.type) ?? extname(file.name).slice(1).toLowerCase()
}

function isImageFile(file: File) {
  return referenceImageExts.includes(getImageExtension(file))
}

export function validateReferenceImage(file: File) {
  if (!isImageFile(file)) throw new Error(`unsupported reference image type: ${file.type}`)
}

function isSvgFile(file: File) {
  return isSvgMimeType(file.type) || extname(file.name).toLowerCase() === '.svg'
}

/** Rasterizes SVG reference images to PNG before uploading to AIGC APIs that reject SVG inputs. */
export async function prepareReferenceImageForAigc(file: File, signal?: AbortSignal): Promise<File> {
  if (!isSvgFile(file)) return file
  const nativeFile = await toNativeFile(file, signal)
  signal?.throwIfAborted()
  const pngBlob = await toPng(nativeFile)
  signal?.throwIfAborted()
  return fromBlob(`${stripExt(file.name)}.png`, pngBlob)
}

export async function validateAnimationReferenceImage(file: File) {
  const { width, height } = await getImageSize(file)
  const minDimension = 256
  const maxDimension = 5760
  if (width < minDimension || height < minDimension || width > maxDimension || height > maxDimension) {
    throw new DefaultException({
      en: `reference image width and height must be between ${minDimension} and ${maxDimension} pixels (current: ${width}×${height})`,
      zh: `参考图宽高须在 ${minDimension}～${maxDimension} 像素之间（当前为 ${width}×${height} 像素）`
    })
  }
}

/** Explicit selection (including null) takes precedence over legacy costume ID. */
export function resolveInitialReferenceImageSelection(
  selection: ReferenceImageSelection | undefined,
  legacyCostumeId: string | null | undefined
): ReferenceImageSelection {
  return selection !== undefined
    ? selection
    : legacyCostumeId == null
      ? null
      : { type: 'costume', costumeId: legacyCostumeId }
}

export function loadReferenceImageSelection(
  selection: StoredReferenceImageSelection | undefined,
  legacyCostumeId: string | null | undefined,
  files: Files
): ReferenceImageSelection {
  if (selection === undefined) {
    return resolveInitialReferenceImageSelection(undefined, legacyCostumeId)
  }
  if (selection?.type !== 'local-image') return selection
  const file = files[selection.filePath]
  return file == null ? null : { type: 'local-image', file }
}

export function exportReferenceImageSelection(
  selection: ReferenceImageSelection,
  files: Files,
  basePath: string
): StoredReferenceImageSelection {
  return selection?.type === 'local-image'
    ? { type: 'local-image', filePath: saveReferenceImageFile(files, basePath, selection.file) }
    : selection
}

/** Store the reference as reference_image.<ext> within the generation's asset directory. */
export function saveReferenceImageFile(files: Files, basePath: string, file: File) {
  const extension = getImageExtension(file)
  const path = `${basePath}/reference_image.${extension}`
  files[path] = file
  return path
}
