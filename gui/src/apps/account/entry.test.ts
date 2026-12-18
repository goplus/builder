import { describe, expect, it } from 'vitest'
import { parseQuery } from 'vue-router'
import { parseEntry } from './entry'

describe('Account Web entry', () => {
  it('distinguishes the home page, direct sign-in, and callbacks', () => {
    expect(parseEntry('/', {}, '')).toEqual({ page: 'home' })
    expect(parseEntry('/sign-in', {}, '')).toEqual({ page: 'create', input: { type: 'signIn' } })
    for (const path of ['/', '/sign-in']) {
      expect(parseEntry(path, {}, '#interaction=handle_A-1')).toEqual({ page: 'resume', handle: 'handle_A-1' })
    }
  })

  it.each([
    ['fr zh-CN en-US', 'zh'],
    ['EN-us zh', 'en'],
    ['fr de', null],
    ['zh-Hans zh', 'zh']
  ])('selects the first supported language in %s', (uiLocales, lang) => {
    expect(parseEntry('/sign-in', { clientID: 'app', requestURI: 'urn:par', uiLocales }, '')).toEqual({
      page: 'create',
      input: { type: 'authorize', clientID: 'app', requestURI: 'urn:par' },
      lang
    })
  })

  it.each([
    ['clientID=app', ''],
    ['requestURI=urn:a', ''],
    ['clientID=&requestURI=urn:a', ''],
    ['clientID=app&requestURI', ''],
    ['clientID=app&clientID=app&requestURI=urn:a', ''],
    ['clientID=app&requestURI=urn:a&requestURI=urn:a', ''],
    ['clientID=app&requestURI=urn:a&uiLocales=en&uiLocales=zh', ''],
    ['clientID=app&requestURI=urn:a', '#interaction=old'],
    ['interaction=old', ''],
    ['uiLocales=zh', '#interaction=old'],
    ['', '#interaction='],
    ['', '#interaction=one&interaction=two'],
    ['', '#interaction=..']
  ])('rejects ambiguous entry %s%s', (query, hash) => {
    expect(parseEntry('/sign-in', parseQuery(query), hash)).toEqual({ page: 'invalid' })
  })
})
