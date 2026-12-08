import { ref, watch, type WatchSource } from 'vue'
import type { File } from '@/models/common/file'
import { Cancelled } from './exception'

/**
 * Map file extension to mime type.
 */
const ext2mime: Record<string, string | undefined> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
  webp: 'image/webp',
  avif: 'image/avif',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  webm: 'audio/webm',
  ttf: 'font/ttf',
  otf: 'font/otf',
  json: 'application/json',
  spx: 'text/plain',
  // `.gox` is text so course programs (e.g. `main_course.gox`) inline as data URLs instead of being uploaded.
  gox: 'text/plain',
  gmx: 'text/plain',
  md: 'text/plain',
  hash: 'text/plain'
}

/**
 * Get mime type from file extension.
 * @param ext the file extension, without dot (`.`)
 * @returns the mime type
 */
export const getMimeFromExt = (ext: string) => ext2mime[ext]

const mime2Ext: Record<string, string | undefined> = Object.fromEntries(
  Object.entries(ext2mime).map(([k, v]) => [v, k])
)

/**
 * Get file extension from mime type.
 * @param mime the mime type
 * @returns the file extension, without dot (`.`)
 */
export function getExtFromMime(mime: string) {
  return mime2Ext[mime]
}

export function isSvgMimeType(type: string) {
  return type === 'image/svg+xml'
}

export const imgExts = ['png', 'jpg', 'jpeg', 'svg', 'webp', 'bmp']
export const audioExts = ['wav', 'mp3', 'ogg', 'webm']

export type FileSelectOptions = {
  /** File extensions to accept, without dot (`.`), e.g. `['png', 'jpg']` */
  accept?: string[]
}

function _selectFile({
  accept = [],
  multiple = false
}: FileSelectOptions & {
  /** Whether to allow selecting multiple files, defaults to `false` */
  multiple?: boolean
}) {
  return new Promise<globalThis.File[]>((resolve, reject) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept.map((ext) => `.${ext}`).join(',')
    input.multiple = multiple

    let settled = false
    // focus event of window is triggered when file dialog is closed
    window.addEventListener(
      'focus',
      () => {
        setTimeout(() => {
          // change event of input not triggered (if triggered, it happens soon after focus event of window)
          if (!settled) reject(new Cancelled())
        }, 1000)
      },
      { once: true }
    )
    input.onchange = async () => {
      resolve(Array.from(input.files!))
      settled = true
    }
    input.click()
  })
}

/** Let the user select single file */
export async function selectFile(options?: FileSelectOptions) {
  const files = await _selectFile({ ...options, multiple: false })
  return files[0]
}

/** Let the user select multiple files */
export function selectFiles(options?: FileSelectOptions) {
  return _selectFile({ ...options, multiple: true })
}

/**
 * Call `onSelect` when the browser returns the files from a directory.
 * Dismissing the folder confirmation can leave the input without a cancel event.
 */
export function selectDirectory(onSelect: (files: globalThis.File[]) => void) {
  const input = document.createElement('input')
  input.type = 'file'
  input.setAttribute('webkitdirectory', '')
  input.onchange = () => {
    const files = input.files
    if (files != null && files.length > 0) onSelect(Array.from(files))
  }
  input.click()
}

/** Get audio exts of formats that current browser support (to decode / play) */
export async function getSupportedAudioExts() {
  // `audio.canPlayType` seems to be more reliable than `MediaRecorder.isTypeSupported` & `navigator.mediaCapabilities.decodingInfo`
  const audio = new Audio()
  return (
    await Promise.all(
      audioExts.map(async (ext) => {
        const mimeType = getMimeFromExt(ext)
        if (mimeType == null) return null
        return audio.canPlayType(mimeType) !== '' ? ext : null
      })
    )
  ).filter(Boolean) as string[]
}

/**
 * Get the raw object URL for a File.
 *
 * NOTE: For URLs used as image resources, check whether `useRenderableImageUrl`
 * is more appropriate. It applies SVG-specific rendering fixes.
 */
export function useFileUrl(fileSource: WatchSource<File | undefined | null>) {
  const urlRef = ref<string | null>(null)
  const loadingRef = ref(false)
  watch(
    fileSource,
    (file, _, onCleanup) => {
      if (file == null) {
        urlRef.value = null
        return
      }
      loadingRef.value = true
      let cancelled = false
      let fileUrlCleanup: (() => void) | null = null
      onCleanup(() => {
        cancelled = true
        urlRef.value = null
        fileUrlCleanup?.()
      })
      file
        .url((cleanup) => {
          if (cancelled) {
            cleanup()
            return
          }
          fileUrlCleanup = cleanup
        })
        .then((url) => {
          if (cancelled) return
          urlRef.value = url
        })
        .catch((e) => {
          if (e instanceof Cancelled) return
          throw e
        })
        .finally(() => {
          loadingRef.value = false
        })
    },
    { immediate: true }
  )
  return [urlRef, loadingRef] as const
}
