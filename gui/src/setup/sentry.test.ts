import * as Sentry from '@sentry/vue'
import { createApp } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { initSentry } from './sentry'

vi.mock('@sentry/vue', () => ({ init: vi.fn(), browserTracingIntegration: vi.fn() }))

function setup(captureConsole = false) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: ['/', '/sign-in', '/sign-in/callback', '/user/:username'].map((path) => ({
      path,
      component: {},
      meta: { isSignInCallback: path === '/sign-in/callback' }
    }))
  })
  initSentry(createApp({}), router, {
    dsn: '',
    tracesSampleRate: 1,
    lspSampleRate: 1,
    attachProps: false,
    captureConsole
  })
  return {
    router,
    config: vi.mocked(Sentry.init).mock.calls[0][0]!,
    tracing: vi.mocked(Sentry.browserTracingIntegration).mock.calls[0][0]!
  }
}

const interaction = 'https://account.example/api/interactions/private-handle/actions'
const entry = 'https://account.example/sign-in?clientID=client&requestURI=private-par'
const callback = '/sign-in/callback?code=private-code&state=private-state'

describe('Account and XBuilder diagnostics', () => {
  beforeEach(() => vi.clearAllMocks())

  it('keeps component diagnostics for embedded widgets', () => {
    initSentry(createApp({}), undefined, { dsn: '', tracesSampleRate: 1, lspSampleRate: 1 })
    const config = vi.mocked(Sentry.init).mock.calls[0][0]!
    expect(config.attachProps).toBe(true)
    const message = { category: 'console', message: 'Widget ready' }
    expect(config.beforeBreadcrumb!(message)).toEqual(message)
  })

  it('keeps route names but not props, query values, fragments or console arguments', () => {
    const { config, tracing } = setup()
    expect(config.attachProps).toBe(false)
    const span = tracing.beforeStartSpan!({
      name: '/user/private-user',
      attributes: { 'params.username': 'private-user', 'query.requestURI': 'private-par', 'sentry.source': 'route' }
    })
    expect(span).toEqual({ name: '/user/:username', attributes: { 'sentry.source': 'route' } })
    expect(config.beforeBreadcrumb!({ category: 'console', message: 'private-password' })).toBeNull()
    const navigation = config.beforeBreadcrumb!({
      category: 'navigation',
      data: { from: entry, to: '/sign-in#interaction=private-handle' }
    })
    expect(navigation?.data).toEqual({ from: '/sign-in', to: '/sign-in' })
    const fetch = config.beforeBreadcrumb!({
      category: 'fetch',
      data: { url: interaction, method: 'POST', status_code: 409, body: 'private-password' }
    })
    expect(fetch?.data).toEqual({ url: '/api/interactions/{interaction}/actions', method: 'POST', status_code: 409 })
  })

  it('preserves ordinary XBuilder diagnostics without console objects or callback messages', async () => {
    const { config, router } = setup(true)
    const message = {
      category: 'console',
      message: 'Failed: ' + callback,
      data: { arguments: [{ code: 'private-code' }] }
    }
    await router.push('/sign-in/callback')
    expect(config.beforeBreadcrumb!(message)).toBeNull()
    await router.replace('/')
    expect(config.beforeBreadcrumb!(message)).toEqual({ category: 'console', message: 'Failed: /sign-in/callback' })
    const frame = { filename: 'https://cdn.example/assets/app.js?key=private-code' }
    const event = await config.beforeSend!(
      { type: undefined, exception: { values: [{ stacktrace: { frames: [frame] } }] } },
      {}
    )
    expect(event?.exception?.values?.[0].stacktrace?.frames?.[0].filename).toBe('https://cdn.example/assets/app.js')
  })

  it('redacts request spans and separate URL attributes', () => {
    const { config } = setup()
    const span = config.beforeSendSpan!({
      trace_id: 'trace',
      span_id: 'span',
      start_timestamp: 1,
      description: 'POST ' + interaction,
      data: {
        url: interaction,
        'http.url': callback,
        'http.query': '?code=private-code',
        'http.fragment': '#interaction=private-handle',
        'http.request.header.cookie': 'private-cookie',
        'http.request.body': 'password=private-password',
        'http.response.body': JSON.stringify({ access_token: 'private-token' }),
        'http.response.header.location': callback
      }
    })
    expect(span.description).toBe('POST /api/interactions/{interaction}/actions')
    expect(span.data).toEqual({ url: '/api/interactions/{interaction}/actions', 'http.url': '/sign-in/callback' })
  })

  it('drops raw request details in both error events and transactions', async () => {
    const { config } = setup()
    const makeEvent = () => ({
      transaction: entry,
      extra: { ctx: 'Failed: ' + interaction },
      request: {
        url: entry,
        query_string: 'state=private-state',
        cookies: { binding: 'private-cookie' },
        data: { password: 'private-password' },
        headers: { Referer: callback, Location: entry }
      },
      contexts: {
        trace: {
          trace_id: 'trace',
          span_id: 'span',
          data: { 'query.code': 'private-code', 'query.state': 'private-state' }
        }
      }
    })
    const event = await config.beforeSend!(
      {
        type: undefined,
        ...makeEvent(),
        level: 'error',
        exception: {
          values: [{ type: 'Error', value: 'Failed: ' + interaction, stacktrace: { frames: [{ filename: callback }] } }]
        }
      },
      {}
    )
    const transaction = await config.beforeSendTransaction!({ ...makeEvent(), type: 'transaction' }, {})
    for (const result of [event, transaction]) {
      expect(result?.transaction).toBe('/sign-in')
      expect(result?.request?.url).toBe('/sign-in')
      expect(JSON.stringify(result)).not.toContain('private-')
    }
    expect(
      await config.beforeSend!({ type: undefined, level: 'error', exception: { values: [{ type: 'Cancelled' }] } }, {})
    ).toBeNull()
  })
})
