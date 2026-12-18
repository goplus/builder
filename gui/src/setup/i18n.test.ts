import { createApp, nextTick } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import { useI18n } from '@/utils/i18n'
import { initI18n } from './i18n'

describe('initI18n', () => {
  it.each([true, false])(
    'keeps language changes in memory when storage is unwritable (blocked: %s)',
    async (blocked) => {
      const previousLang = document.documentElement.getAttribute('lang')
      vi.stubGlobal('localStorage', {
        getItem() {
          if (blocked) throw new DOMException('Storage blocked', 'SecurityError')
          return 'zh'
        },
        setItem() {
          throw new DOMException('Storage full', 'QuotaExceededError')
        }
      })
      const app = createApp(() => null)
      try {
        initI18n(app, 'en')
        app.mount(document.createElement('div'))
        expect(document.documentElement.lang).toBe(blocked ? 'en' : 'zh')
        const language = blocked ? 'zh' : 'en'
        app.runWithContext(useI18n).setLang(language)
        await nextTick()
        expect(document.documentElement.lang).toBe(language)
      } finally {
        app.unmount()
        vi.unstubAllGlobals()
        if (previousLang == null) document.documentElement.removeAttribute('lang')
        else document.documentElement.lang = previousLang
      }
    }
  )

  it.each([
    ['en', 'zh'],
    ['zh', 'en']
  ] as const)('syncs the document language for a site configured with %s', async (defaultLang, otherLang) => {
    const root = document.documentElement
    const previousLang = root.getAttribute('lang')
    const key = 'spx-gui-language'
    const previousPreference = localStorage.getItem(key)
    localStorage.setItem(key, otherLang)
    const app = createApp(() => null)
    initI18n(app, defaultLang)
    app.mount(document.createElement('div'))
    try {
      const i18n = app.runWithContext(useI18n)
      expect(root.lang).toBe(otherLang)
      i18n.setLang(defaultLang)
      await nextTick()
      expect(root.lang).toBe(defaultLang)
      i18n.setLang(otherLang)
      await nextTick()
      expect(root.lang).toBe(otherLang)
    } finally {
      app.unmount()
      if (previousLang == null) root.removeAttribute('lang')
      else root.lang = previousLang
      if (previousPreference == null) localStorage.removeItem(key)
      else localStorage.setItem(key, previousPreference)
    }
  })
})
