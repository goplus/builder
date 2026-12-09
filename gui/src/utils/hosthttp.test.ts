import { afterEach, describe, expect, it, vi } from 'vitest'
import { createHostHTTPTransport } from './hosthttp'

const token = 'mock-access-token'
const path = '/ai-interaction/turns'

function setup(getAccessToken = vi.fn(async () => token)) {
  const fetch = vi.fn<typeof globalThis.fetch>()
  vi.stubGlobal('fetch', fetch)
  const transport = createHostHTTPTransport({
    baseUrl: new URL('https://api.test/api/'),
    getAccessToken,
    allowedRequests: [{ method: 'POST', path }]
  })
  const ctrl = new AbortController()
  return { fetch, getAccessToken, ctrl, request: () => transport.request('POST', path, '{}', ctrl.signal), transport }
}

afterEach(() => vi.unstubAllGlobals())

describe('host HTTP transport', () => {
  it('sends an authorized request and returns the HTTP status, headers and body', async () => {
    const { fetch, ctrl, request } = setup()
    const body = '{"code":42901,"msg":"Rate limited"}'
    fetch.mockResolvedValue(new Response(body, { status: 429, headers: { 'Retry-After': '2' } }))

    expect(await request()).toMatchObject({ status: 429, headers: { 'retry-after': '2' }, body })
    expect(fetch).toHaveBeenCalledWith('https://api.test/api' + path, {
      method: 'POST',
      headers: expect.any(Headers),
      body: '{}',
      signal: ctrl.signal,
      credentials: 'omit',
      redirect: 'error'
    })
    expect(new Headers(fetch.mock.calls[0][1]?.headers).get('Authorization')).toBe('Bearer ' + token)
  })

  it('only grants the configured method and path', async () => {
    const { fetch, getAccessToken, ctrl, transport } = setup()

    await expect(transport.request('GET', path, null, ctrl.signal)).rejects.toThrow('outside the allowlist')
    await expect(transport.request('POST', '/ai-interaction/archives', '{}', ctrl.signal)).rejects.toThrow(
      'outside the allowlist'
    )
    expect(getAccessToken).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
  })

  it.each(['header', 'body'])('rejects a credential echoed in the response %s', async (location) => {
    const { fetch, request } = setup()
    fetch.mockResolvedValue(
      new Response(location === 'body' ? token : '{}', {
        headers: location === 'header' ? { 'X-Mock': token } : {}
      })
    )

    await expect(request()).rejects.toThrow('HTTP response contains credentials')
  })

  it('cancels during token acquisition and skips the request after the token arrives', async () => {
    let resolveToken!: (token: string) => void
    const tokenResult = new Promise<string>((resolve) => (resolveToken = resolve))
    const { request, getAccessToken, ctrl, fetch } = setup(vi.fn(() => tokenResult))
    const result = request()
    await Promise.resolve()
    expect(getAccessToken).toHaveBeenCalledOnce()

    ctrl.abort()
    await expect(result).rejects.toThrow('HTTP request canceled')
    resolveToken(token)
    await tokenResult
    expect(fetch).not.toHaveBeenCalled()
  })
})
