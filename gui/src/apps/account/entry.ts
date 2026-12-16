import type { LocationQuery } from 'vue-router'
import type { Lang } from '@/utils/i18n'
import type { CreateInteraction } from '@/apis/account/interactions'

type AccountEntry =
  | { page: 'home' }
  | { page: 'create'; input: CreateInteraction; lang?: Lang | null }
  | { page: 'resume'; handle: string }
  | { page: 'invalid' }

function preferredLanguage(locales: string) {
  for (const locale of locales.split(' ')) {
    const lang = locale.toLowerCase().split('-')[0]
    if (lang === 'en' || lang === 'zh') return lang
  }
  return null
}

export function parseEntry(path: string, query: LocationQuery, hash: string): AccountEntry {
  const keys = Object.keys(query)
  if (hash !== '') {
    const match = /^#interaction=([a-zA-Z0-9_-]+)$/.exec(hash)
    if (match == null || keys.length !== 0) return { page: 'invalid' }
    return { page: 'resume', handle: match[1] }
  }
  if (keys.length === 0) {
    return path === '/' ? { page: 'home' } : { page: 'create', input: { type: 'signIn' } }
  }
  const { clientID, requestURI, uiLocales = '' } = query
  if (
    path !== '/sign-in' ||
    keys.some((key) => !['clientID', 'requestURI', 'uiLocales'].includes(key)) ||
    typeof clientID !== 'string' ||
    clientID.trim() === '' ||
    typeof requestURI !== 'string' ||
    requestURI.trim() === '' ||
    typeof uiLocales !== 'string'
  ) {
    return { page: 'invalid' }
  }
  return { page: 'create', input: { type: 'authorize', clientID, requestURI }, lang: preferredLanguage(uiLocales) }
}
