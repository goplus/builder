import { afterEach, describe, expect, it, vi } from 'vitest'
import { DefaultException } from '@/utils/exception'
import { connectFrameBridge, parseOrigin, toRunnerError } from './frame-bridge'
import { unwrapMessage, wrapMessage, type FrameMessage, type XBuilderRunnerIntent } from './protocol'

const fallback = { en: 'Fallback', zh: '兜底' }

describe('parseOrigin', () => {
  it('accepts serialized origins only', () => {
    expect(parseOrigin('https://example.com')).toBe('https://example.com')
    expect(parseOrigin('http://localhost:5173')).toBe('http://localhost:5173')
    expect(parseOrigin('https://example.com/')).toBeNull()
    expect(parseOrigin('https://example.com/path')).toBeNull()
    expect(parseOrigin('null')).toBeNull()
    expect(parseOrigin('')).toBeNull()
    expect(parseOrigin(null)).toBeNull()
  })
})

describe('toRunnerError', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('uses the user message when available', () => {
    const userMessage = { en: 'Not found', zh: '未找到' }
    expect(toRunnerError(new DefaultException(userMessage), fallback)).toEqual({
      message: userMessage,
      detail: 'Not found'
    })
  })

  it('falls back for other values', () => {
    expect(toRunnerError(new Error('boom'), fallback)).toEqual({ message: fallback, detail: 'boom' })
    expect(toRunnerError('panic', fallback)).toEqual({ message: fallback, detail: 'panic' })
    expect(toRunnerError(null, fallback)).toEqual({ message: fallback, detail: null })
  })

  it('omits details outside development builds', () => {
    vi.stubEnv('DEV', false)
    expect(toRunnerError(new Error('status 403 for file: https://signed.test/a'), fallback)).toEqual({
      message: fallback,
      detail: null
    })
  })
})

function setup() {
  const handleIntent = vi.fn<(intent: XBuilderRunnerIntent) => void>()
  const parent = { postMessage: vi.fn() }
  const self = Object.assign(new EventTarget(), { parent }) as unknown as Window
  const handleControls = vi.fn()
  const bridge = connectFrameBridge(self, 'https://host.test', handleIntent, handleControls)
  const posted = () =>
    parent.postMessage.mock.calls.map(([data, origin]) => [unwrapMessage<FrameMessage>(data), origin])
  function receive(data: unknown, { source = parent as unknown, origin = 'https://host.test' } = {}) {
    const event = new MessageEvent('message', { data, origin })
    Object.defineProperty(event, 'source', { value: source })
    self.dispatchEvent(event)
  }
  return { bridge, posted, receive, handleIntent, handleControls }
}

describe('connectFrameBridge', () => {
  it('announces readiness and posts state to the parent origin', () => {
    const { bridge, posted } = setup()
    bridge.postState({ type: 'idle' })
    expect(posted()).toEqual([
      [{ type: 'ready' }, 'https://host.test'],
      [{ type: 'state', state: { type: 'idle' } }, 'https://host.test']
    ])
  })

  it('passes intents to the frame without replying', () => {
    const { posted, receive, handleIntent } = setup()
    receive(wrapMessage({ type: 'intent', intent: { playing: true, restart: 0 } }))
    receive(wrapMessage({ type: 'intent', intent: { playing: false, restart: 0 } }))
    expect(handleIntent.mock.calls).toEqual([[{ playing: true, restart: 0 }], [{ playing: false, restart: 0 }]])
    expect(posted()).toHaveLength(1)
  })

  it('handles controls visibility without replying', () => {
    const { posted, receive, handleControls } = setup()
    receive(wrapMessage({ type: 'controls', visible: true }))
    receive(wrapMessage({ type: 'controls', visible: false }))
    expect(handleControls.mock.calls).toEqual([[true], [false]])
    expect(posted()).toHaveLength(1)
  })

  it('ignores messages from other origins, other sources and other protocols', () => {
    const { receive, handleIntent } = setup()
    const intent = wrapMessage({ type: 'intent', intent: { playing: true, restart: 0 } })
    receive(intent, { origin: 'https://evil.test' })
    receive(intent, { source: {} })
    receive({ ...intent, version: 2 })
    receive({ type: 'intent', intent: { playing: true, restart: 0 } })
    expect(handleIntent).not.toHaveBeenCalled()
  })

  it('stops handling messages after dispose', () => {
    const { bridge, receive, handleIntent } = setup()
    bridge.dispose()
    receive(wrapMessage({ type: 'intent', intent: { playing: true, restart: 0 } }))
    expect(handleIntent).not.toHaveBeenCalled()
  })
})
