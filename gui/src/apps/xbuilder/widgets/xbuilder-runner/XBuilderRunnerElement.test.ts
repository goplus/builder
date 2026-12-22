import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { unwrapMessage, wrapMessage, type FrameMessage, type ParentMessage, type XBuilderRunnerState } from './protocol'
import { XBuilderRunnerCommandError, XBuilderRunnerElement } from './XBuilderRunnerElement'
import './index'

const frameOrigin = 'https://frame.test'

// The frame page is not served in tests; answer happy-dom's request for it with an empty page.
type HappyDOMFetchSettings = { interceptor: unknown }
const happyDOMFetch = (window as unknown as { happyDOM: { settings: { fetch: HappyDOMFetchSettings } } }).happyDOM
  .settings.fetch

let previousInterceptor: unknown
beforeEach(() => {
  XBuilderRunnerElement.frameUrl = new URL(`${frameOrigin}/frame.html`)
  previousInterceptor = happyDOMFetch.interceptor
  happyDOMFetch.interceptor = {
    beforeAsyncRequest: async ({ request }: { request: Request }) =>
      request.url.startsWith(frameOrigin)
        ? new Response('<!doctype html><html></html>', { headers: { 'Content-Type': 'text/html' } })
        : undefined
  }
})

afterEach(() => {
  happyDOMFetch.interceptor = previousInterceptor
  XBuilderRunnerElement.frameUrl = null
  document.body.innerHTML = ''
  vi.useRealTimers()
})

function mount(attrs: Record<string, string> = { owner: 'alice', name: 'demo' }) {
  const el = document.createElement('xbuilder-runner') as XBuilderRunnerElement
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
  const states: XBuilderRunnerState[] = []
  el.addEventListener('statechange', (e) => states.push((e as CustomEvent<XBuilderRunnerState>).detail))
  document.body.append(el)
  return { el, states }
}

function getIframe(el: XBuilderRunnerElement) {
  const iframes = el.shadowRoot!.querySelectorAll('iframe')
  expect(iframes).toHaveLength(1)
  return iframes[0]
}

function spyFrame(el: XBuilderRunnerElement) {
  const frameWindow = getIframe(el).contentWindow!
  const postMessage = vi.spyOn(frameWindow, 'postMessage').mockImplementation(() => {})
  const sent = () => postMessage.mock.calls.map(([data, origin]) => [unwrapMessage<ParentMessage>(data), origin])
  function receive(message: FrameMessage, { source = frameWindow as unknown, origin = frameOrigin } = {}) {
    const event = new MessageEvent('message', { data: wrapMessage(message), origin })
    Object.defineProperty(event, 'source', { value: source })
    window.dispatchEvent(event)
  }
  return { sent, receive }
}

describe('XBuilderRunnerElement', () => {
  it('embeds the frame with project and parent origin', () => {
    const { el, states } = mount()
    const url = new URL(getIframe(el).src)
    expect(url.origin + url.pathname).toBe(`${frameOrigin}/frame.html`)
    expect(url.searchParams.get('owner')).toBe('alice')
    expect(url.searchParams.get('name')).toBe('demo')
    expect(url.searchParams.get('parentOrigin')).toBe(location.origin)
    expect(getIframe(el).allow).toContain('autoplay')
    expect(el.state).toEqual({ type: 'loading' })
    // The initial state is `loading`, so inserting the element does not fire `statechange`.
    expect(states).toEqual([])
  })

  it('reflects frame state and ignores untrusted messages', () => {
    const { el, states } = mount()
    const { receive } = spyFrame(el)
    receive({ type: 'state', state: { type: 'idle' } }, { origin: 'https://evil.test' })
    receive({ type: 'state', state: { type: 'idle' } }, { source: window })
    receive({ type: 'state', state: { type: 'running' } })
    expect(el.state).toEqual({ type: 'running' })
    expect(states).toEqual([{ type: 'running' }])
  })

  it('fires statechange only when the state changes', () => {
    const { el, states } = mount()
    const { receive } = spyFrame(el)
    const error = { message: { en: 'Failed', zh: '失败' }, detail: 'boom' }
    for (const state of [
      { type: 'loading' },
      { type: 'idle' },
      { type: 'idle' },
      { type: 'starting', progress: 0.5 },
      { type: 'starting', progress: 0.5 },
      { type: 'starting', progress: 0.8 },
      { type: 'failed', error },
      { type: 'failed', error: { ...error, message: { ...error.message } } },
      { type: 'failed', error: { ...error, detail: 'other' } }
    ] as const) {
      receive({ type: 'state', state })
    }
    expect(states).toEqual([
      { type: 'idle' },
      { type: 'starting', progress: 0.5 },
      { type: 'starting', progress: 0.8 },
      { type: 'failed', error },
      { type: 'failed', error: { ...error, detail: 'other' } }
    ])
  })

  it('sends commands after the frame is ready', async () => {
    const { el } = mount()
    const { sent, receive } = spyFrame(el)
    const running = el.run()
    await Promise.resolve()
    expect(sent()).toEqual([])

    receive({ type: 'ready' })
    await vi.waitFor(() =>
      expect(sent()).toEqual([
        [{ type: 'controls', visible: false }, frameOrigin],
        [{ type: 'command', id: 1, command: 'run' }, frameOrigin]
      ])
    )
    receive({ type: 'result', id: 1, error: null })
    await expect(running).resolves.toBeUndefined()

    const stopping = el.stop()
    await vi.waitFor(() => expect(sent()).toHaveLength(3))
    const error = { message: { en: 'Failed', zh: '失败' }, detail: 'boom' }
    receive({ type: 'result', id: 2, error })
    await expect(stopping).rejects.toEqual(new XBuilderRunnerCommandError(error))
  })

  it('syncs the controls attribute without replacing the frame', async () => {
    const { el } = mount({ owner: 'alice', name: 'demo', controls: '' })
    const iframe = getIframe(el)
    const { sent, receive } = spyFrame(el)
    receive({ type: 'ready' })
    await vi.waitFor(() => expect(sent()).toEqual([[{ type: 'controls', visible: true }, frameOrigin]]))

    el.removeAttribute('controls')
    await vi.waitFor(() => expect(sent().at(-1)).toEqual([{ type: 'controls', visible: false }, frameOrigin]))
    expect(getIframe(el)).toBe(iframe)
  })

  it('replaces the frame when the project changes', async () => {
    const { el, states } = mount()
    const first = getIframe(el)
    const { receive } = spyFrame(el)
    receive({ type: 'ready' })
    receive({ type: 'state', state: { type: 'running' } })
    const pending = el.run()

    el.setAttribute('owner', 'bob')
    el.setAttribute('name', 'other')
    await Promise.resolve()

    await expect(pending).rejects.toThrow('disposed')
    expect(first.isConnected).toBe(false)
    const url = new URL(getIframe(el).src)
    expect([url.searchParams.get('owner'), url.searchParams.get('name')]).toEqual(['bob', 'other'])
    expect(states.at(-1)).toEqual({ type: 'loading' })
  })

  // Upgrading existing markup also requests resets for an unchanged project; happy-dom does not follow that order.
  it('keeps the frame when attributes are set to the same project', async () => {
    const { el, states } = mount()
    const iframe = getIframe(el)
    el.setAttribute('owner', 'alice')
    el.setAttribute('name', 'demo')
    await Promise.resolve()
    expect(getIframe(el)).toBe(iframe)
    expect(states).toEqual([])
  })

  it('removes the frame when disconnected', async () => {
    const { el } = mount()
    const iframe = getIframe(el)
    const pending = el.run()
    el.remove()
    expect(iframe.isConnected).toBe(false)
    await expect(pending).rejects.toThrow('disposed')
    await expect(el.run()).rejects.toThrow('not connected')
  })

  it('fails when the frame is not ready in time', async () => {
    vi.useFakeTimers()
    const { el } = mount()
    const running = el.run()
    const assertion = expect(running).rejects.toBeInstanceOf(XBuilderRunnerCommandError)
    await vi.advanceTimersByTimeAsync(30_000)
    await assertion
    expect(el.state).toMatchObject({ type: 'failed', error: { message: { en: 'Failed to load the runner' } } })
  })
})
