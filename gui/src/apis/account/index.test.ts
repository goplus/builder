import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiException, ApiExceptionCode } from '@/apis/common/exception'
import { accountClient } from './common'
import { checkUsername, createInteraction, readInteraction, submitAction, type Interaction } from './interactions'
import { accountOAuthApisForXBuilder, accountOAuthClientForXBuilder } from './oauth'
import { getRetryAfter, getSession, listSignInMethods } from '.'

function makeApiException(code: ApiExceptionCode, meta?: unknown) {
  return new ApiException(code, 'request failed', {
    req: new Request('https://account.example.com/api/session'),
    meta
  })
}

function interaction(type: 'authorize' | 'signIn' = 'authorize'): Interaction {
  const progress = {
    handle: 'interaction-A',
    version: 7,
    expiresAt: '2026-07-08T10:20:00Z',
    status: 'active' as const,
    step: 'signIn' as const,
    providers: []
  }
  return type === 'authorize'
    ? { ...progress, type, app: { displayName: 'Example App' }, scope: 'account:user:read', actions: ['cancel'] }
    : { ...progress, type, actions: ['cancel'] }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('Account Web API', () => {
  it('serializes interaction creation using a browser lock and sends the original request', async () => {
    const signal = new AbortController().signal
    const input = { type: 'authorize', clientID: 'app', requestURI: 'urn:request' } as const
    const state = interaction()
    const request = vi.fn((_name, _options, fn) => fn())
    vi.stubGlobal('navigator', { locks: { request } })
    const post = vi.spyOn(accountClient, 'post').mockResolvedValue(state)

    expect(await createInteraction(input, signal)).toEqual(state)
    expect(request).toHaveBeenCalledWith('builder-account-create-interaction', { signal }, expect.any(Function))
    expect(post).toHaveBeenCalledWith('/interactions', input, { signal })
  })

  it('loads progress by handle and lists one page of session-scoped sign-in methods', async () => {
    const signal = new AbortController().signal
    const get = vi
      .spyOn(accountClient, 'get')
      .mockResolvedValueOnce(interaction())
      .mockResolvedValueOnce({ total: 0, data: [] })
    await readInteraction('interaction-A', signal)
    expect(get).toHaveBeenCalledWith('/interactions/interaction-A', {}, { signal })
    await listSignInMethods({ pageIndex: 2, pageSize: 5 }, signal)
    expect(get).toHaveBeenCalledWith('/user/identities', { pageIndex: 2, pageSize: 5 }, { signal })
  })

  it('returns a signed-out session only on unauthorized responses', async () => {
    vi.spyOn(accountClient, 'get')
      .mockRejectedValueOnce(makeApiException(ApiExceptionCode.errorUnauthorized))
      .mockRejectedValueOnce(makeApiException(ApiExceptionCode.errorForbidden))
    expect(await getSession()).toBeNull()
    await expect(getSession()).rejects.toMatchObject({ code: 40300 })
  })

  it('posts checks and local actions as versioned JSON without sending display data', async () => {
    const signal = new AbortController().signal
    const state = interaction('signIn')
    const post = vi.spyOn(accountClient, 'post').mockResolvedValueOnce({ available: false }).mockResolvedValue(state)
    expect(await checkUsername(state, 'alex', signal)).toEqual({ available: false })
    expect(post).toHaveBeenCalledWith(
      '/interactions/interaction-A/actions',
      {
        action: 'checkUsername',
        username: 'alex',
        expectedVersion: 7
      },
      { signal }
    )
    for (const action of ['cancel', 'confirmRemoval', 'verifyAgain', 'switchAccount'] as const) {
      expect(await submitAction(state, { action }, signal)).toEqual(state)
      expect(post).toHaveBeenLastCalledWith(
        '/interactions/interaction-A/actions',
        { action, expectedVersion: 7 },
        { signal }
      )
    }
  })

  it.each([
    { action: 'authenticate', provider: 'github' },
    { action: 'continueAuthentication' },
    { action: 'retryAuthentication' },
    { action: 'continueToApp' },
    { action: 'approve' },
    { action: 'returnToApp' },
    { action: 'cancel' }
  ] as const)('navigates with a same-origin POST form for $action', async (input) => {
    const formSubmit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(function (
      this: HTMLFormElement
    ) {
      expect(this.isConnected).toBe(true)
      expect(this.getAttribute('action')).toBe(new URL('/api/interactions/interaction-A/actions', location.origin).href)
      expect(this.method).toBe('post')
      expect(Object.fromEntries(new FormData(this))).toEqual({ ...input, expectedVersion: '7' })
    })
    expect(await submitAction(interaction(), input, new AbortController().signal)).toBeNull()
    expect(formSubmit).toHaveBeenCalledOnce()
    expect(document.querySelector('form')).toBeNull()
  })
})

describe('getRetryAfter', () => {
  it('returns a future retry time only for generic request throttling', () => {
    const retryAfter = Date.now() + 30_000
    expect(getRetryAfter(makeApiException(ApiExceptionCode.errorTooManyRequests, { retryAfter }))).toBe(retryAfter)
    expect(getRetryAfter(makeApiException(ApiExceptionCode.errorRateLimitExceeded, { retryAfter }))).toBeNull()
    expect(getRetryAfter(makeApiException(ApiExceptionCode.errorTooManyRequests, { retryAfter: null }))).toBeNull()
    expect(
      getRetryAfter(makeApiException(ApiExceptionCode.errorTooManyRequests, { retryAfter: Date.now() }))
    ).toBeNull()
  })
})

describe('XBuilder OAuth', () => {
  const request = {
    client_id: 'app',
    redirect_uri: 'https://app.example/callback',
    state: 'state',
    code_challenge: 'challenge',
    ui_locales: 'zh en'
  }
  const exchange = {
    client_id: request.client_id,
    redirect_uri: request.redirect_uri,
    code: 'code',
    code_verifier: 'verifier'
  }
  const refresh = { client_id: request.client_id, refresh_token: 'refresh' }
  const token = {
    access_token: 'access',
    token_type: 'Bearer',
    expires_in: 300,
    scope: 'account:user:read'
  }

  it('sends only the authorization parameters supported by hosted sign-in', async () => {
    const response = { request_uri: 'urn:request', expires_in: 600 }
    const post = vi.spyOn(accountOAuthClientForXBuilder, 'postForm').mockResolvedValue(response)
    const input = { ...request, xbuilder_provider: 'github', xbuilder_provider_code: 'obsolete' }
    const { signal } = new AbortController()
    await expect(accountOAuthApisForXBuilder.createPAR(input, signal)).resolves.toEqual(response)
    expect(post).toHaveBeenCalledWith(
      '/oauth/par',
      {
        ...request,
        response_type: 'code',
        code_challenge_method: 'S256',
        scope: 'account:user:read'
      },
      { signal }
    )
  })

  it('rejects a missing request URI before navigation', async () => {
    vi.spyOn(accountOAuthClientForXBuilder, 'postForm').mockResolvedValue({ expires_in: 600 })
    await expect(accountOAuthApisForXBuilder.createPAR(request)).rejects.toThrow(
      'Invalid pushed authorization response'
    )
  })

  it('uses the same response contract for token exchange and refresh', async () => {
    const post = vi.spyOn(accountOAuthClientForXBuilder, 'postForm').mockResolvedValue(token)
    await expect(accountOAuthApisForXBuilder.exchangeToken(exchange)).resolves.toEqual(token)
    expect(post).toHaveBeenLastCalledWith('/oauth/token', { grant_type: 'authorization_code', ...exchange })
    await expect(accountOAuthApisForXBuilder.refreshToken(refresh)).resolves.toEqual(token)
    expect(post).toHaveBeenLastCalledWith('/oauth/token', { grant_type: 'refresh_token', ...refresh })
  })

  it.each([null, 'not JSON', { ...token, access_token: '' }, { ...token, expires_in: 0 }])(
    'rejects malformed token response %# without reporting its contents',
    async (body) => {
      vi.spyOn(accountOAuthClientForXBuilder, 'postForm').mockResolvedValue(body)
      await expect(accountOAuthApisForXBuilder.exchangeToken(exchange)).rejects.toThrow(
        /^Invalid OAuth token response$/
      )
    }
  )
})
