import { createFileWithWebUrl } from '@/models/common/cloud'

export const defaultProjectThumbnailUrl = new URL('./default-project/thumbnail.jpeg', import.meta.url).href
export const defaultProjectThumbnail = createFileWithWebUrl(defaultProjectThumbnailUrl, 'thumbnail.jpeg')
