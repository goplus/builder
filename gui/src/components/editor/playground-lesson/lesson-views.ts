/**
 * The Lesson Editor shows a lesson as views, one per part of it: the lesson itself (its settings), the learner's
 * project, the videos and the lesson program. Views have fixed route identifiers independent of lesson file paths.
 */

import type { LocaleMessage } from '@/utils/i18n'
import type { PathSegments } from '@/utils/route'
import type { IconType } from '@/components/ui'

export type LessonView = 'lesson' | 'project' | 'videos' | 'images' | 'program'

/**
 * The views in display order. The images view is hidden until the lesson format defines images and some lesson API
 * uses them; the model still loads and saves the images a lesson has.
 */
export const lessonViews: LessonView[] = ['lesson', 'project', 'videos', 'program']

export type ResourceView = 'videos' | 'images'

export type OpenView = { view: LessonView }

export function getViewLabel(view: LessonView): LocaleMessage {
  switch (view) {
    case 'lesson':
      return { en: 'Settings', zh: '设置' }
    case 'project':
      return { en: 'Project', zh: '项目' }
    case 'videos':
      return { en: 'Videos', zh: '视频' }
    case 'images':
      return { en: 'Pictures', zh: '图片' }
    case 'program':
      return { en: 'Program', zh: '程序' }
  }
}

export function getViewIcon(view: LessonView): IconType {
  switch (view) {
    case 'lesson':
      return 'graduationCap'
    case 'project':
      return 'gamepad'
    case 'videos':
      return 'video'
    case 'images':
      return 'picture'
    case 'program':
      return 'code'
  }
}

export function getViewPath(view: LessonView): PathSegments {
  return view === 'lesson' ? [] : [view]
}

export function resolveView(path: PathSegments): { open: OpenView; path: PathSegments } {
  const view = lessonViews.find((view) => view === path[0]) ?? 'lesson'
  return { open: { view }, path: view === 'project' ? path : getViewPath(view) }
}
