import type { LocaleMessage } from '@/utils/i18n'
import { validatePathSegment } from '@/utils/path'
import { getStringLengthInCodePoints } from '@/utils/utils'
import { getValidName } from '@/models/common/name'

import type { Video } from './video'
import type { Image } from './image'
import type { PlaygroundCourseProject } from './project'

const assetNameMaxLength = 100

/** A resource name is the name of its directory, so it has to be a single path segment. */
function validateAssetName(name: string): LocaleMessage | null {
  if (name === '') return { en: 'The name must not be blank', zh: '名字不可为空' }
  if (getStringLengthInCodePoints(name) > assetNameMaxLength) {
    return {
      en: `The name is too long (maximum is ${assetNameMaxLength} characters)`,
      zh: `名字长度超出限制（最多 ${assetNameMaxLength} 个字符）`
    }
  }
  return validatePathSegment(name) ?? null
}

export function validateVideoName(name: string, project: PlaygroundCourseProject | null): LocaleMessage | null {
  const err = validateAssetName(name)
  if (err != null) return err
  if (project?.videos.some((video) => video.name === name)) {
    return { en: `Video with name ${name} already exists`, zh: '存在同名的视频' }
  }
  return null
}

export function ensureValidVideoName(name: string, videos: readonly Video[]) {
  const base = validateAssetName(name) == null ? name : 'video'
  return getValidName(
    base,
    (candidate) => validateAssetName(candidate) == null && !videos.some((item) => item.name === candidate)
  )
}

export function validateImageName(name: string, project: PlaygroundCourseProject | null): LocaleMessage | null {
  const err = validateAssetName(name)
  if (err != null) return err
  if (project?.images.some((image) => image.name === name)) {
    return { en: `Image with name ${name} already exists`, zh: '存在同名的图片' }
  }
  return null
}

export function ensureValidImageName(name: string, images: readonly Image[]) {
  const base = validateAssetName(name) == null ? name : 'image'
  return getValidName(
    base,
    (candidate) => validateAssetName(candidate) == null && !images.some((item) => item.name === candidate)
  )
}
