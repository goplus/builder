import { createFileWithWebUrl } from '@/models/common/cloud/file'

const defaultCourseThumbnailUrl = new URL('./default-course-thumbnail.png', import.meta.url).href
export const defaultCourseThumbnail = createFileWithWebUrl(defaultCourseThumbnailUrl, 'thumbnail.png')
