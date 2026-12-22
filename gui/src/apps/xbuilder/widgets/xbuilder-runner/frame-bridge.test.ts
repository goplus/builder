import { afterEach, describe, expect, it, vi } from 'vitest'
import { DefaultException } from '@/utils/exception'
import { connectFrameBridge, parseOrigin, toRunnerError } from './frame-bridge'
import { unwrapMessage, wrapMessage, type FrameMessage, type XBuilderRunnerCommand } from './protocol'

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

function setup(handleCommand = vi.fn(async (_command: XBuilderRunnerCommand) => {})) {
  const parent = { postMessage: vi.fn() }
  const self = Object.assign(new EventTarget(), { parent }) as unknown as Window
  const handleControls = vi.fn()
  const bridge = connectFrameBridge(self, 'https://host.test', handleCommand, handleControls)
  const posted = () =>
    parent.postMessage.mock.calls.map(([data, origin]) => [unwrapMessage<FrameMessage>(data), origin])
  function receive(data: unknown, { source = parent as unknown, origin = 'https://host.test' } = {}) {
    const event = new MessageEvent('message', { data, origin })
    Object.defineProperty(event, 'source', { value: source })
    self.dispatchEvent(event)
  }
  return { bridge, posted, receive, handleCommand, handleControls }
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

  it('handles commands and reports results', async () => {
    const handleCommand = vi.fn(async (command: XBuilderRunnerCommand) => {
      if (command === 'stop') throw new Error('stop failed')
    })
    const { posted, receive } = setup(handleCommand)
    receive(wrapMessage({ type: 'command', id: 1, command: 'run' }))
    receive(wrapMessage({ type: 'command', id: 2, command: 'stop' }))
    await vi.waitFor(() => expect(posted()).toHaveLength(3))
    expect(handleCommand.mock.calls).toEqual([['run'], ['stop']])
    expect(posted().slice(1)).toEqual([
      [{ type: 'result', id: 1, error: null }, 'https://host.test'],
      [
        {
          type: 'result',
          id: 2,
          error: { message: { en: 'Failed to control the project', zh: '控制项目失败' }, detail: 'stop failed' }
        },
        'https://host.test'
      ]
    ])
  })

  it('handles controls visibility without replying', () => {
    const { posted, receive, handleControls } = setup()
    receive(wrapMessage({ type: 'controls', visible: true }))
    receive(wrapMessage({ type: 'controls', visible: false }))
    expect(handleControls.mock.calls).toEqual([[true], [false]])
    expect(posted()).toHaveLength(1)
  })

  it('ignores messages from other origins, other sources and other protocols', async () => {
    const { receive, handleCommand } = setup()
    const command = wrapMessage({ type: 'command', id: 1, command: 'run' })
    receive(command, { origin: 'https://evil.test' })
    receive(command, { source: {} })
    receive({ ...command, version: 2 })
    receive({ type: 'command', id: 1, command: 'run' })
    await Promise.resolve()
    expect(handleCommand).not.toHaveBeenCalled()
  })

  it('stops handling commands after dispose', async () => {
    const { bridge, receive, handleCommand } = setup()
    bridge.dispose()
    receive(wrapMessage({ type: 'command', id: 1, command: 'run' }))
    await Promise.resolve()
    expect(handleCommand).not.toHaveBeenCalled()
  })
})
