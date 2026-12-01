import type { LocaleMessage } from '@/utils/i18n'

export function validateGuidedCourseEntrypoint(value: string): LocaleMessage | null {
  if (value === '') return { en: 'Enter a starting path', zh: '请输入起始地址' }
  if (value.startsWith('/')) {
    try {
      if (new URL(value, window.location.origin).origin === window.location.origin) return null
    } catch {
      // An invalid URL gets the same form error as an external one.
    }
  }
  return { en: 'Enter an XBuilder path starting with /', zh: '请输入以 / 开头的 XBuilder 站内路径' }
}
