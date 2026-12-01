import type { LocaleMessage } from '@/utils/i18n'
import type { CourseKind } from '@/apis/course-series'
import { ProjectType } from '@/apis/project'

export const courseProjectTypes = {
  guided: ProjectType.GuidedCourse,
  playground: ProjectType.PlaygroundCourse
} as const satisfies Record<CourseKind, ProjectType>

export const courseKindNames: Record<CourseKind, LocaleMessage> = {
  guided: { en: 'Guided', zh: '引导式' },
  playground: { en: 'Playground', zh: '目标式' }
}
