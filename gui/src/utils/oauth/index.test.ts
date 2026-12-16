import { beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { promiseForSignal } from '@/utils/disposable'

import {
  createPendingOAuthAuthorizationStorage,
  createPKCEAuthorizationRequest,
  OAuthFlow,
  parseOAuthCallbackParams,
  type OAuthAPIs,
  type PendingOAuthAuthorization
} from './index'

type PendingSignInData = {
  returnTo: string
}

const storageKey = 'test-pending-oauth-authorization'
const pendingAuthorizationStorage = createPendingOAuthAuthorizationStorage<PendingSignInData>(storageKey)

function createOAuthAPIs(): OAuthAPIs {
  return {
    createPAR: vi.fn(async () => ({ request_uri: 'urn:test:request-uri' })),
    buildAuthorizeUrl: vi.fn(() => 'https://account.example.com/oauth/authorize?request_uri=urn:test:request-uri'),
    exchangeToken: vi.fn(async () => ({ access_token: 'access-token', expires_in: 3600 })),
    refreshToken: vi.fn(async () => ({ access_token: 'refreshed-access-token', expires_in: 3600 })),
    revokeToken: vi.fn(async () => {})
  }
}

function createOAuthFlow(apis: OAuthAPIs) {
  return new OAuthFlow<PendingSignInData>(apis, {
    clientId: 'client-1',
    redirectUri: 'https://app.example.com/sign-in/callback?app=example',
    parseData: z.object({ returnTo: z.string() }).parse,
    pendingAuthorizationStorageKey: storageKey
  })
}

describe('oauth utils', () => {
  beforeEach(() => {
    sessionStorage.clear()
  })

  it('creates PKCE authorization request values', async () => {
    const request = await createPKCEAuthorizationRequest()

    expect(request.state).toMatch(/^[\w-]+$/)
    expect(request.codeVerifier).toMatch(/^[\w-]+$/)
    expect(request.codeChallenge).toMatch(/^[\w-]+$/)
    expect(request.state).not.toBe(request.codeVerifier)
    expect(request.codeVerifier).not.toBe(request.codeChallenge)
  })

  it('parses oauth callback params', () => {
    expect(parseOAuthCallbackParams('?code=abc&state=xyz')).toEqual({ code: 'abc', state: 'xyz' })
  })

  it('preserves values without trimming or treating unrelated query parameters as results', () => {
    expect(parseOAuthCallbackParams('?app=example&code=+abc%2B&state=%20xyz+')).toEqual({
      code: ' abc+',
      state: ' xyz '
    })
    expect(parseOAuthCallbackParams('?state=s&error=access_denied+')).toEqual({ state: 's', error: 'access_denied ' })
  })

  it.each([
    'code=abc',
    'error=access_denied',
    'state=s',
    'state=&code=a',
    'state=s&code=',
    'state=s&error=',
    'state=s&code=a&error=',
    'state=s&code=a&error=access_denied',
    'state=s&code=a&code=a',
    'state=s&error=b&error=b',
    'state=s&state=s&code=a',
    'state=s&state=&error=b'
  ])('rejects malformed callback %s without consuming the pending request', async (search) => {
    const apis = createOAuthAPIs()
    const flow = createOAuthFlow(apis)
    const pending = { state: 's', codeVerifier: 'verifier', data: { returnTo: '/' } }
    pendingAuthorizationStorage.write(pending)
    await expect(flow.completeAuthorization(search)).rejects.toThrow('Invalid OAuth callback parameters')
    expect(pendingAuthorizationStorage.read()).toEqual(pending)
    expect(apis.exchangeToken).not.toHaveBeenCalled()
  })

  it('stores pending oauth authorization state in session storage', () => {
    const pending: PendingOAuthAuthorization<PendingSignInData> = {
      state: 'state-1',
      codeVerifier: 'verifier-1',
      data: { returnTo: '/projects' }
    }

    pendingAuthorizationStorage.write(pending)
    expect(pendingAuthorizationStorage.read()).toEqual(pending)

    pendingAuthorizationStorage.clear()
    expect(pendingAuthorizationStorage.read()).toBe(null)
  })

  it('clears invalid pending oauth authorization state', () => {
    sessionStorage.setItem(storageKey, '{')

    expect(pendingAuthorizationStorage.read()).toBe(null)
    expect(sessionStorage.getItem(storageKey)).toBe(null)
  })

  it('creates oauth authorization through PAR and stores pending authorization state', async () => {
    const apis = createOAuthAPIs()
    const flow = createOAuthFlow(apis)

    const result = await flow.createAuthorization({ data: { returnTo: '/projects' } })
    const pending = pendingAuthorizationStorage.read()
    if (pending == null) throw new Error('missing test pending authorization')

    expect(result).toEqual({
      authorizeUrl: 'https://account.example.com/oauth/authorize?request_uri=urn:test:request-uri'
    })
    expect(apis.createPAR).toHaveBeenCalledWith(
      {
        client_id: 'client-1',
        redirect_uri: 'https://app.example.com/sign-in/callback?app=example',
        state: pending.state,
        code_challenge: expect.any(String)
      },
      undefined
    )
    expect(apis.buildAuthorizeUrl).toHaveBeenCalledWith({
      client_id: 'client-1',
      request_uri: 'urn:test:request-uri'
    })
    expect(pending.data).toEqual({ returnTo: '/projects' })
  })

  it('passes UI locales when creating oauth authorization', async () => {
    const apis = createOAuthAPIs()
    const flow = createOAuthFlow(apis)

    await flow.createAuthorization({ data: { returnTo: '/projects' }, uiLocales: 'zh' })
    const pending = pendingAuthorizationStorage.read()
    if (pending == null) throw new Error('missing test pending authorization')

    expect(apis.createPAR).toHaveBeenCalledWith(
      {
        client_id: 'client-1',
        redirect_uri: 'https://app.example.com/sign-in/callback?app=example',
        state: pending.state,
        code_challenge: expect.any(String),
        ui_locales: 'zh'
      },
      undefined
    )
  })

  it('completes oauth authorization by exchanging callback code for token', async () => {
    const apis = createOAuthAPIs()
    const flow = createOAuthFlow(apis)
    await flow.createAuthorization({ data: { returnTo: '/projects' } })
    const pending = pendingAuthorizationStorage.read()
    if (pending == null) throw new Error('missing test pending authorization')

    const result = await flow.completeAuthorization(`?app=example&code=code-1&state=${pending.state}`)

    expect(apis.exchangeToken).toHaveBeenCalledWith({
      client_id: 'client-1',
      redirect_uri: 'https://app.example.com/sign-in/callback?app=example',
      code: 'code-1',
      code_verifier: pending.codeVerifier
    })
    expect(result).toEqual({
      token: { access_token: 'access-token', expires_in: 3600 },
      extraData: { returnTo: '/projects' }
    })
    expect(pendingAuthorizationStorage.read()).toBe(null)
  })

  it.each(['code=code-1', 'error=access_denied'])('matches state exactly before consuming %s', async (response) => {
    const apis = createOAuthAPIs()
    const flow = createOAuthFlow(apis)
    await flow.createAuthorization({ data: { returnTo: '/projects' } })
    const pending = pendingAuthorizationStorage.read()!
    await expect(flow.completeAuthorization(`?${response}&state=+${pending.state}`)).rejects.toThrow(
      'OAuth state mismatch'
    )
    expect(pendingAuthorizationStorage.read()).toEqual(pending)
    expect(apis.exchangeToken).not.toHaveBeenCalled()
  })

  it('consumes an error once without exchanging a code', async () => {
    const apis = createOAuthAPIs()
    const flow = createOAuthFlow(apis)
    const data = { returnTo: '/projects' }
    await flow.createAuthorization({ data })
    const search = `?error=access_denied&state=${pendingAuthorizationStorage.read()!.state}`
    await expect(flow.completeAuthorization(search)).resolves.toEqual({ error: 'access_denied', extraData: data })
    await expect(flow.completeAuthorization(search)).rejects.toThrow('Missing pending')
    expect(apis.exchangeToken).not.toHaveBeenCalled()
    expect(pendingAuthorizationStorage.read()).toBeNull()
  })

  it('consumes the code before exchange and preserves a newer request on failure', async () => {
    const apis = createOAuthAPIs()
    const flow = createOAuthFlow(apis)
    const data = { returnTo: '/projects' }
    await flow.createAuthorization({ data })
    const search = `?code=first&state=${pendingAuthorizationStorage.read()!.state}`
    const controller = new AbortController()
    vi.mocked(apis.exchangeToken).mockReturnValueOnce(promiseForSignal(controller.signal))
    const result = flow.completeAuthorization(search)
    await expect(flow.completeAuthorization(search)).rejects.toThrow('Missing pending')
    await flow.createAuthorization({ data: { returnTo: '/new' } })
    const next = pendingAuthorizationStorage.read()
    controller.abort(new TypeError('offline'))
    await expect(result).resolves.toEqual({ exchangeFailed: true, extraData: data })
    await expect(flow.completeAuthorization(search)).rejects.toThrow('OAuth state mismatch')
    expect(pendingAuthorizationStorage.read()).toEqual(next)
    expect(apis.exchangeToken).toHaveBeenCalledOnce()
  })

  it('rejects late results after cancellation', async () => {
    const apis = createOAuthAPIs()
    const flow = createOAuthFlow(apis)
    await flow.createAuthorization({ data: { returnTo: '/' } })
    const search = `?code=late&state=${pendingAuthorizationStorage.read()!.state}`
    flow.cancelAuthorization()
    await expect(flow.completeAuthorization(search)).rejects.toThrow('Missing pending')
    expect(apis.exchangeToken).not.toHaveBeenCalled()
    expect(pendingAuthorizationStorage.read()).toBeNull()
  })
})
