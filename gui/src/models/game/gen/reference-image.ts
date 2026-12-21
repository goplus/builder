import { getExtFromMime, imgExts, isSvgMimeType } from '@/utils/file'
import { toPng } from '@/utils/img'
import { extname, stripExt } from '@/utils/path'
import { DefaultException } from '@/utils/exception'
import { fromBlob, getImageSize, toNativeFile, type File, type Files } from '../../common/file'
import type { Sprite } from '../sprite'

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

const minAnimationRefDimension = 256
const maxAnimationRefDimension = 5760
const targetMinSvgDimension = 512

function getSvgRasterizeSize({ width, height }: { width: number; height: number }) {
  if (width <= 0 || height <= 0) return null
  const minSide = Math.min(width, height)
  const maxSide = Math.max(width, height)
  if (minSide >= minAnimationRefDimension && maxSide <= maxAnimationRefDimension) {
    return { width, height }
  }
  const maxScale = maxAnimationRefDimension / maxSide
  const scale = minSide < minAnimationRefDimension ? Math.min(targetMinSvgDimension / minSide, maxScale) : maxScale
  return {
    width: Math.min(maxAnimationRefDimension, Math.max(1, Math.round(width * scale))),
    height: Math.min(maxAnimationRefDimension, Math.max(1, Math.round(height * scale)))
  }
}

/** Rasterizes SVG reference images to PNG before uploading to AIGC APIs that reject SVG inputs. */
export async function prepareReferenceImageForAigc(file: File, signal?: AbortSignal): Promise<File> {
  if (!isSvgFile(file)) return file
  const sourceSize = await getImageSize(file)
  signal?.throwIfAborted()
  const outputSize = getSvgRasterizeSize(sourceSize)
  const nativeFile = await toNativeFile(file, signal)
  signal?.throwIfAborted()
  const pngBlob = await toPng(nativeFile, outputSize)
  signal?.throwIfAborted()
  const pngFile = fromBlob(`${stripExt(file.name)}.png`, pngBlob)
  if (outputSize != null) pngFile.meta.imgSize = outputSize
  return pngFile
}

export async function validateAnimationReferenceImage(file: File) {
  const { width, height } = await getImageSize(file)
  if (
    width < minAnimationRefDimension ||
    height < minAnimationRefDimension ||
    width > maxAnimationRefDimension ||
    height > maxAnimationRefDimension
  ) {
    throw new DefaultException({
      en: `reference image width and height must be between ${minAnimationRefDimension} and ${maxAnimationRefDimension} pixels (current: ${width}×${height})`,
      zh: `参考图宽高须在 ${minAnimationRefDimension}～${maxAnimationRefDimension} 像素之间（当前为 ${width}×${height} 像素）`
    })
  }
}

export function resolveReferenceCostume(sprite: Sprite | null, selection: ReferenceImageSelection | null | undefined) {
  if (selection?.type !== 'costume') return null
  return sprite?.costumes.find((costume) => costume.id === selection.costumeId) ?? null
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
