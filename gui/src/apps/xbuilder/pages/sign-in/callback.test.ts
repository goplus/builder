import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import type { App } from 'vue'
import { RouterView, type Router } from 'vue-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createI18n } from '@/utils/i18n'
import { createPendingOAuthAuthorizationStorage } from '@/utils/oauth'
import { accountOAuthApisForXBuilder as oauth, accountOAuthClientForXBuilder } from '@/apis/account/oauth'
import * as users from '@/apis/user'
import { initSignedIn, type SignedIn } from '@/stores/user'
import { makeSignedInUser } from '@/stores/user/test'
import { initRouter } from '../../router'

const error = vi.hoisted(() => vi.fn())
vi.mock('@/components/ui', () => ({
  UIError: {
    props: ['retry'],
    template: '<div role="alert"><slot /><slot name="sub-message" /><button @click="retry">Retry</button></div>'
  },
  useMessage: () => ({ error })
}))
vi.mock('../community/search.vue', () => ({ searchKeywordQueryParamName: 'q' }))

enableAutoUnmount(afterEach)

const storageKey = 'builder-pending-oauth-authorization'
const pending = createPendingOAuthAuthorizationStorage(storageKey)
const codeVerifier = 'v'.repeat(64)
const returnTo = '/start?mode=edit#code'
const fallbackTo = '/list#course-123'
const data = { signInId: 'id', returnTo, fallbackTo }

function openCallback(search: string) {
  window.history.replaceState(null, '', '/sign-in/callback?' + search)
  let router!: Router
  let signedIn!: SignedIn
  const page = mount(RouterView, {
    global: {
      directives: { radar: {} },
      plugins: [
        createI18n({ lang: 'en' }),
        [VueQueryPlugin, { queryClient: new QueryClient() }],
        {
          install(app: App) {
            router = initRouter(app)
            for (const path of ['/start', '/list']) {
              router.addRoute({ path, component: { template: '<div>Destination</div>' } })
            }
            signedIn = initSignedIn(app, { oauthClientId: 'client' })
          }
        }
      ]
    }
  })
  expect(window.location.pathname).toBe('/sign-in/callback')
  expect(window.location.search).toBe('')
  expect(window.location.hash).toBe('')
  expect(window.history.state.current).toBe('/sign-in/callback')
  return { router, page, signedIn }
}

describe('XBuilder sign-in callback', () => {
  beforeEach(() => {
    error.mockReset()
    pending.write({ state: 'match', codeVerifier, data })
    vi.spyOn(oauth, 'exchangeToken').mockResolvedValue({ access_token: 'new-token', expires_in: 3600 })
    vi.spyOn(users, 'getSignedInUser').mockResolvedValue(makeSignedInUser('alice')!)
  })

  afterEach(() => {
    window.history.replaceState(null, '', '/')
    localStorage.clear()
    sessionStorage.clear()
    vi.restoreAllMocks()
  })

  it('removes credentials before routing and returns to the saved destination on success', async () => {
    const { router, signedIn } = openCallback('code=+abc&state=match&returnTo=/other#ignored')
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe(returnTo))
    expect(oauth.exchangeToken).toHaveBeenCalledExactlyOnceWith({
      client_id: 'client',
      redirect_uri: window.location.origin + '/sign-in/callback',
      code: ' abc',
      code_verifier: codeVerifier
    })
    expect(signedIn.username).toBe('alice')
    expect(pending.read()).toBeNull()
    expect(error).not.toHaveBeenCalled()
  })

  it.each(['access_denied', 'invalid_request', 'temporarily_unavailable', 'server_error', 'unknown'])(
    'returns to the saved fallback on %s without exchanging or changing credentials',
    async (reason) => {
      const saved = JSON.stringify({
        signInId: 'prior',
        username: 'bob',
        accessToken: 'previous',
        accessTokenExpiresAt: Date.now() + 3600000
      })
      localStorage.setItem('builder-user', saved)
      vi.mocked(users.getSignedInUser).mockResolvedValue(makeSignedInUser('bob')!)
      const { router, signedIn } = openCallback(`state=match&error=${reason}&fallbackTo=/other`)
      await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe(fallbackTo))
      expect(signedIn.username).toBe('bob')
      expect(localStorage.getItem('builder-user')).toBe(saved)
      expect(oauth.exchangeToken).not.toHaveBeenCalled()
      expect(pending.read()).toBeNull()
      if (reason === 'access_denied') expect(error).not.toHaveBeenCalled()
      else expect(error).toHaveBeenCalledExactlyOnceWith('Sign-in failed. Please try again.')
    }
  )

  it.each(['code=a&error=b&state=match', 'state=other&error=access_denied', 'state=match&state=match&code=a'])(
    'rejects %s on the callback page without using a pending destination',
    async (search) => {
      const record = pending.read()
      const { page, router } = openCallback(search)
      await vi.waitFor(() => expect(page.text()).toContain('Sign-in failed'))
      expect(router.currentRoute.value.fullPath).toBe('/sign-in/callback')
      expect(pending.read()).toEqual(record)
      expect(oauth.exchangeToken).not.toHaveBeenCalled()
      expect(error).not.toHaveBeenCalled()
    }
  )

  it.each([
    '{',
    JSON.stringify({ state: 'match', codeVerifier, data: { returnTo } }),
    JSON.stringify({ state: 'match', codeVerifier, data: { returnTo, fallbackTo } }),
    JSON.stringify({ state: 'match', codeVerifier, data: { ...data, signInId: '' } }),
    JSON.stringify({ state: 'match', codeVerifier, data: { ...data, fallbackTo: null } }),
    JSON.stringify({ state: 'match', codeVerifier, data: { ...data, returnTo: '//other.example' } }),
    JSON.stringify({ state: 'match', codeVerifier, data: null }),
    JSON.stringify({ state: 'match', codeVerifier: 'short', data }),
    JSON.stringify({ state: 'match', data })
  ])('rejects unsupported pending record %# before exchanging a code', async (stored) => {
    sessionStorage.setItem(storageKey, stored)
    const { page, router } = openCallback('code=abc&state=match')
    await vi.waitFor(() => expect(page.text()).toContain('Sign-in failed'))
    expect(router.currentRoute.value.fullPath).toBe('/sign-in/callback')
    expect(oauth.exchangeToken).not.toHaveBeenCalled()
    expect(users.getSignedInUser).not.toHaveBeenCalled()
    expect(sessionStorage.getItem(storageKey)).toBeNull()
    expect(localStorage.getItem('builder-user')).toBeNull()
  })

  it('starts a fresh request only on explicit retry after an unsupported callback', async () => {
    pending.write({ state: 'match', codeVerifier, data: { returnTo } })
    const par = vi.spyOn(oauth, 'createPAR').mockResolvedValue({ request_uri: 'urn:new' })
    vi.spyOn(oauth, 'buildAuthorizeUrl').mockReturnValue('https://account.example/authorize')
    const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {})
    const { page } = openCallback('state=match&error=access_denied')
    await vi.waitFor(() => expect(page.text()).toContain('Sign-in failed'))
    expect(par).not.toHaveBeenCalled()
    await page.get('button').trigger('click')
    await vi.waitFor(() => expect(assign).toHaveBeenCalledOnce())
    expect(pending.read()?.state).not.toBe('match')
    expect(pending.read()?.data).toMatchObject({ returnTo: '/', fallbackTo: '/' })
    expect(oauth.exchangeToken).not.toHaveBeenCalled()
  })

  it('does not discard a different request even if its data is unsupported', async () => {
    const record = { state: 'newer', codeVerifier, data: { returnTo } }
    pending.write(record)
    const { page } = openCallback('code=abc&state=match')
    await vi.waitFor(() => expect(page.text()).toContain('Sign-in failed'))
    expect(pending.read()).toEqual(record)
    expect(oauth.exchangeToken).not.toHaveBeenCalled()
  })

  it.each(['exchange', 'empty response', 'profile'])(
    'returns to the list after %s failure without reusing the code',
    async (step) => {
      if (step === 'exchange') vi.mocked(oauth.exchangeToken).mockRejectedValue(new TypeError('offline'))
      else if (step === 'empty response') {
        vi.mocked(oauth.exchangeToken).mockRestore()
        vi.spyOn(oauth, 'exchangeToken')
        vi.spyOn(accountOAuthClientForXBuilder, 'postForm').mockResolvedValue(null)
      } else vi.mocked(users.getSignedInUser).mockRejectedValue(new TypeError('offline'))
      const { router, signedIn } = openCallback('code=abc&state=match')
      await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe(fallbackTo))
      expect(error).toHaveBeenCalledExactlyOnceWith('Sign-in failed. Please try again.')
      expect(signedIn.isSignedIn).toBe(false)
      expect(oauth.exchangeToken).toHaveBeenCalledOnce()
      if (step !== 'profile') expect(users.getSignedInUser).not.toHaveBeenCalled()
      expect(pending.read()).toBeNull()
    }
  )

  it.each(['id', 'prior'])('recovers only the result saved for this request (%s)', async (signInId) => {
    vi.mocked(oauth.exchangeToken).mockImplementation(async () => {
      localStorage.setItem(
        'builder-user',
        JSON.stringify({
          signInId,
          username: 'alice',
          accessToken: 'saved-token',
          accessTokenExpiresAt: Date.now() + 3600000
        })
      )
      throw new TypeError('offline')
    })
    const { router, signedIn } = openCallback('code=abc&state=match')
    const recovered = signInId === 'id'
    await vi.waitFor(() => expect(router.currentRoute.value.fullPath).toBe(recovered ? returnTo : fallbackTo))
    expect(error).toHaveBeenCalledTimes(recovered ? 0 : 1)
    expect(signedIn.isSignedIn).toBe(recovered)
    expect(oauth.exchangeToken).toHaveBeenCalledOnce()
    expect(pending.read()).toBeNull()
  })
})
